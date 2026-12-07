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
