import logging
import os
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from lib import settings
from lib.auth import current_user
from lib.db import db

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payments", tags=["payments"])

# Server-side price book — the client only ever sends a plan id.
# These amounts intentionally match the public DigiCon pricing page.
PLANS: dict[str, dict] = {
    "pro_monthly": {"amount": 11.0, "label": "DigiCon Pro — Monthly", "period": "month", "plan": "pro"},
    "pro_yearly": {"amount": 111.0, "label": "DigiCon Pro — Yearly", "period": "year", "plan": "pro"},
}


class CheckoutRequest(BaseModel):
    plan_id: str = Field(max_length=40)
    origin_url: str = Field(max_length=300)


class CheckoutResponse(BaseModel):
    checkout_url: str
    session_id: str


class PaymentStatus(BaseModel):
    session_id: str
    status: str
    payment_status: str


def _api_key() -> str:
    api_key = os.environ.get("STRIPE_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="Stripe checkout is not configured.")
    return api_key


_PATH_SEGMENT = re.compile(r"^[A-Za-z0-9._~-]+$")


def _return_base(origin_url: str) -> str:
    """Validate the SPA's origin_url and return "<scheme>://<host>[/<base path>]".

    Only scheme + host are checked against FRONTEND_ORIGINS; the path is the SPA's deploy
    base path (e.g. /digicon on GitHub Pages) and is kept, normalized, so Stripe returns the
    user to the right place. Queries, fragments, credentials and dot-segments are rejected.
    """
    try:
        parts = urlsplit(origin_url.strip())
    except ValueError:
        raise HTTPException(status_code=400, detail="Unsupported origin")
    if parts.scheme not in ("http", "https") or not parts.netloc or "@" in parts.netloc:
        raise HTTPException(status_code=400, detail="Unsupported origin")
    if parts.query or parts.fragment:
        raise HTTPException(status_code=400, detail="Unsupported origin")
    origin = f"{parts.scheme}://{parts.netloc}".lower()
    if origin not in [o.lower() for o in settings.FRONTEND_ORIGINS]:
        raise HTTPException(status_code=400, detail="Unsupported origin")
    segments = [seg for seg in parts.path.split("/") if seg]
    if any(seg in (".", "..") or not _PATH_SEGMENT.match(seg) for seg in segments):
        raise HTTPException(status_code=400, detail="Unsupported origin")
    return origin + "".join(f"/{seg}" for seg in segments)


@router.get("/plans")
async def plans():
    return [
        {"id": pid, "label": p["label"], "amount": p["amount"], "period": p["period"]}
        for pid, p in PLANS.items()
    ]


@router.post("/checkout", response_model=CheckoutResponse)
async def create_checkout(body: CheckoutRequest, user: dict = Depends(current_user)):
    plan = PLANS.get(body.plan_id)
    if not plan:
        raise HTTPException(status_code=400, detail="Unknown plan")

    origin = _return_base(body.origin_url)

    api_key = _api_key()
    try:
        session = await run_in_threadpool(
            lambda: stripe.checkout.Session.create(
                api_key=api_key,
                mode="payment",
                # Cards settle synchronously. Delayed methods would also be granted via
                # checkout.session.async_payment_succeeded below, but are not offered.
                payment_method_types=["card"],
                line_items=[
                    {
                        "quantity": 1,
                        "price_data": {
                            "currency": "usd",
                            "unit_amount": round(plan["amount"] * 100),
                            "product_data": {"name": plan["label"]},
                        },
                    }
                ],
                success_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
                cancel_url=f"{origin}/payment/cancel",
                client_reference_id=user["id"],
                metadata={"user_id": user["id"], "plan_id": body.plan_id},
            )
        )
    except stripe.StripeError:
        logger.exception("Stripe checkout session creation failed")
        raise HTTPException(status_code=502, detail="Could not create checkout session")
    await db.payment_transactions.insert_one(
        {
            "session_id": session.id,
            "user_id": user["id"],
            "plan_id": body.plan_id,
            "amount": plan["amount"],
            "currency": "usd",
            "status": "initiated",
            "payment_status": "pending",
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        }
    )
    return CheckoutResponse(checkout_url=session.url, session_id=session.id)


async def _grant(record: dict) -> None:
    """Idempotent: flip the transaction to paid and upgrade the user's plan."""
    result = await db.payment_transactions.update_one(
        {"session_id": record["session_id"], "payment_status": {"$ne": "paid"}},
        {"$set": {"status": "completed", "payment_status": "paid",
                  "updated_at": datetime.now(timezone.utc)}},
    )
    if result.modified_count and record.get("user_id"):
        plan = PLANS.get(record.get("plan_id", ""), {}).get("plan", "pro")
        await db.users.update_one({"id": record["user_id"]}, {"$set": {"plan": plan}})


@router.get("/status/{session_id}", response_model=PaymentStatus)
async def payment_status(session_id: str, user: dict = Depends(current_user)):
    record = await db.payment_transactions.find_one({"session_id": session_id})
    if not record or record.get("user_id") != user["id"]:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if record.get("payment_status") != "paid":
        try:
            api_key = _api_key()
            remote = await run_in_threadpool(
                lambda: stripe.checkout.Session.retrieve(session_id, api_key=api_key)
            )
            if remote.payment_status == "paid":
                await _grant(record)
                record = await db.payment_transactions.find_one({"session_id": session_id}) or record
        except Exception:  # transient Stripe error / not configured — report DB state
            pass
    return PaymentStatus(
        session_id=session_id, status=record["status"], payment_status=record["payment_status"]
    )


webhook_router = APIRouter(tags=["payments"])

# Both carry the Checkout Session; the grant still requires payment_status == "paid".
GRANTING_EVENTS = ("checkout.session.completed", "checkout.session.async_payment_succeeded")


@webhook_router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Stripe webhook is not configured.")
    body = await request.body()
    try:
        event = stripe.Webhook.construct_event(
            body, request.headers.get("Stripe-Signature", ""), secret
        )
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid webhook signature")

    if event["type"] in GRANTING_EVENTS:
        obj = event["data"]["object"]
        session_id = obj["id"] if "id" in obj else None
        paid = ("payment_status" in obj) and obj["payment_status"] == "paid"
        if paid and session_id:
            record = await db.payment_transactions.find_one({"session_id": session_id})
            if not record:
                record = await _record_from_metadata(session_id, obj)
            if record:
                await _grant(record)
    return {"status": "ok"}


async def _record_from_metadata(session_id: str, obj) -> dict | None:
    """Orphan paid session (transaction row never written): rebuild it from session metadata."""
    metadata = obj["metadata"] if "metadata" in obj and obj["metadata"] else {}
    user_id = metadata["user_id"] if "user_id" in metadata else None
    plan_id = metadata["plan_id"] if "plan_id" in metadata else None
    if not user_id or plan_id not in PLANS:
        logger.warning("Paid Stripe session %s has no usable metadata; ignoring", session_id)
        return None
    logger.warning("Paid Stripe session %s had no transaction row; restoring from metadata", session_id)
    now = datetime.now(timezone.utc)
    record = {
        "session_id": session_id,
        "user_id": user_id,
        "plan_id": plan_id,
        "amount": PLANS[plan_id]["amount"],
        "currency": "usd",
        "status": "initiated",
        "payment_status": "pending",
        "created_at": now,
        "updated_at": now,
    }
    await db.payment_transactions.update_one(
        {"session_id": session_id}, {"$setOnInsert": record}, upsert=True
    )
    return record
