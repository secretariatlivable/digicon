import types

import pytest
import stripe

USER = {"id": "u1", "email": "a@example.com", "name": "A", "plan": "free"}
OTHER = {"id": "u2", "email": "b@example.com", "name": "B", "plan": "free"}
ORIGIN = "https://app.example.com"


async def test_checkout_rejects_unknown_origin(client, auth_headers):
    headers = await auth_headers(USER)
    r = await client.post(
        "/api/payments/checkout",
        json={"plan_id": "pro_monthly", "origin_url": "https://evil.example"},
        headers=headers,
    )
    assert r.status_code == 400
    assert r.json()["detail"] == "Unsupported origin"


async def test_checkout_creates_transaction(client, auth_headers, db, monkeypatch):
    captured = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return types.SimpleNamespace(id="cs_1", url="https://checkout.stripe.com/x")

    monkeypatch.setattr(stripe.checkout.Session, "create", fake_create)
    headers = await auth_headers(USER)
    r = await client.post(
        "/api/payments/checkout",
        json={"plan_id": "pro_monthly", "origin_url": ORIGIN + "/"},
        headers=headers,
    )
    assert r.status_code == 200
    assert r.json() == {"checkout_url": "https://checkout.stripe.com/x", "session_id": "cs_1"}
    row = await db.payment_transactions.find_one({"session_id": "cs_1"})
    assert row["user_id"] == "u1"
    assert captured["mode"] == "payment"
    assert captured["client_reference_id"] == "u1"
    assert captured["line_items"][0]["price_data"]["unit_amount"] == 1100
    assert captured["success_url"].startswith(ORIGIN + "/payment/success")


async def test_status_hidden_from_other_users(client, auth_headers, db):
    await db.payment_transactions.insert_one(
        {"session_id": "cs_9", "user_id": "u1", "plan_id": "pro_monthly",
         "status": "initiated", "payment_status": "pending"}
    )
    headers = await auth_headers(OTHER)
    r = await client.get("/api/payments/status/cs_9", headers=headers)
    assert r.status_code == 404


async def test_webhook_bad_signature_400(client):
    r = await client.post("/api/webhook/stripe", content=b"{}", headers={"Stripe-Signature": "bad"})
    assert r.status_code == 400


async def test_webhook_paid_grants_pro_once(client, auth_headers, db, monkeypatch):
    await auth_headers(USER)
    await db.payment_transactions.insert_one(
        {"session_id": "cs_2", "user_id": "u1", "plan_id": "pro_monthly",
         "status": "initiated", "payment_status": "pending"}
    )
    event = {"type": "checkout.session.completed",
             "data": {"object": {"id": "cs_2", "payment_status": "paid"}}}
    monkeypatch.setattr(stripe.Webhook, "construct_event", lambda payload, sig, secret: event)
    for _ in range(2):
        r = await client.post("/api/webhook/stripe", content=b"{}", headers={"Stripe-Signature": "s"})
        assert r.status_code == 200
    assert (await db.users.find_one({"id": "u1"}))["plan"] == "pro"
    assert (await db.payment_transactions.find_one({"session_id": "cs_2"}))["payment_status"] == "paid"


def _signed(payload: bytes, secret: str = "whsec_test") -> dict:
    import hashlib
    import hmac
    import time

    t = str(int(time.time()))
    sig = hmac.new(secret.encode(), f"{t}.".encode() + payload, hashlib.sha256).hexdigest()
    return {"Stripe-Signature": f"t={t},v1={sig}", "Content-Type": "application/json"}


def _event(session_id: str, metadata: dict | None = None) -> bytes:
    import json

    obj = {"id": session_id, "object": "checkout.session", "payment_status": "paid"}
    if metadata is not None:
        obj["metadata"] = metadata
    return json.dumps(
        {"id": "evt_1", "object": "event", "type": "checkout.session.completed", "data": {"object": obj}}
    ).encode()


async def test_webhook_real_signature_grants_pro(client, auth_headers, db):
    await auth_headers(USER)
    await db.payment_transactions.insert_one(
        {"session_id": "cs_3", "user_id": "u1", "plan_id": "pro_monthly",
         "status": "initiated", "payment_status": "pending"}
    )
    payload = _event("cs_3")
    r = await client.post("/api/webhook/stripe", content=payload, headers=_signed(payload))
    assert r.status_code == 200
    assert (await db.users.find_one({"id": "u1"}))["plan"] == "pro"


async def test_webhook_orphan_session_restored_from_metadata(client, auth_headers, db):
    await auth_headers(USER)
    payload = _event("cs_4", {"user_id": "u1", "plan_id": "pro_yearly"})
    r = await client.post("/api/webhook/stripe", content=payload, headers=_signed(payload))
    assert r.status_code == 200
    assert (await db.users.find_one({"id": "u1"}))["plan"] == "pro"
    assert (await db.payment_transactions.find_one({"session_id": "cs_4"}))["payment_status"] == "paid"


async def test_webhook_orphan_with_bad_plan_ignored(client, auth_headers, db):
    await auth_headers(USER)
    payload = _event("cs_5", {"user_id": "u1", "plan_id": "nope"})
    r = await client.post("/api/webhook/stripe", content=payload, headers=_signed(payload))
    assert r.status_code == 200
    assert (await db.users.find_one({"id": "u1"}))["plan"] == "free"
    assert await db.payment_transactions.find_one({"session_id": "cs_5"}) is None
