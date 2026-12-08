"""Final-review hardening: QR target, legacy auth gating, base-path checkout, async payments."""
import json
import types

import jwt
import pytest
import stripe

from lib.auth import ALGO, COOKIE
from tests.conftest import PRODUCTION_ENV
from tests.test_payments import _signed

USER = {"id": "u1", "email": "a@example.com", "name": "A", "plan": "free", "onboarded": True}


async def _card(db, slug="jane", published=True):
    await db.cards.insert_one(
        {"id": f"card-{slug}", "user_id": "u1", "slug": slug, "name": "Jane", "published": published}
    )


# ---------- 1. QR code target ----------


async def test_qr_encodes_public_app_url(client, db, monkeypatch, reload_settings):
    reload_settings(PUBLIC_APP_URL="https://app.example.com/digicon/")
    import qrcode

    from routers import cards

    captured = []
    real_make = qrcode.make

    def fake_make(data, **kw):
        captured.append(data)
        return real_make(data, **kw)

    monkeypatch.setattr(cards.qrcode, "make", fake_make)
    await _card(db)
    r = await client.get("/api/public/cards/jane/qr.png")
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert captured == ["https://app.example.com/digicon/c/jane"]


async def test_qr_unpublished_card_404(client, db):
    await _card(db, slug="hidden", published=False)
    r = await client.get("/api/public/cards/hidden/qr.png")
    assert r.status_code == 404


def test_public_app_url_dev_default(reload_settings, monkeypatch):
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    mod = reload_settings(APP_ENV="development")
    assert mod.PUBLIC_APP_URL == "http://localhost:3000"


def test_public_app_url_required_in_production(reload_settings, monkeypatch):
    env = {k: v for k, v in PRODUCTION_ENV.items() if k != "PUBLIC_APP_URL"}
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    mod = reload_settings(**env)
    with pytest.raises(RuntimeError, match="PUBLIC_APP_URL"):
        mod.validate_settings()


def test_production_env_fixture_is_valid(reload_settings):
    reload_settings(**PRODUCTION_ENV).validate_settings()


# ---------- 7. Legacy password auth is development-only ----------


async def test_legacy_login_404_in_production(client, reload_settings):
    reload_settings(**PRODUCTION_ENV)
    r = await client.post("/api/auth/login", json={"email": "a@example.com", "password": "whatever1"})
    assert r.status_code == 404
    r = await client.post(
        "/api/auth/signup", json={"name": "Al", "email": "a@example.com", "password": "whatever1"}
    )
    assert r.status_code == 404
    # Gated before body validation: no 422 hints that the route exists.
    assert (await client.post("/api/auth/login", json={})).status_code == 404


async def test_legacy_cookie_ignored_in_production(client, db, reload_settings):
    mod = reload_settings(**PRODUCTION_ENV)
    await db.users.insert_one(dict(USER))
    token = jwt.encode({"sub": USER["id"]}, mod.JWT_SECRET, algorithm=ALGO)
    r = await client.get("/api/auth/me", headers={"Cookie": f"{COOKIE}={token}"})
    assert r.status_code == 401


async def test_legacy_cookie_still_works_in_development(client, auth_headers):
    headers = await auth_headers(USER)
    r = await client.get("/api/auth/me", headers=headers)
    assert r.status_code == 200


def test_dev_secret_is_random_per_process(reload_settings, monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    first = reload_settings(APP_ENV="development").JWT_SECRET
    second = reload_settings(APP_ENV="development").JWT_SECRET
    assert first != "digicon-dev-secret"
    assert len(first) >= 32
    assert first != second


def test_generated_dev_secret_warns(reload_settings, monkeypatch, caplog):
    import logging

    monkeypatch.delenv("JWT_SECRET", raising=False)
    mod = reload_settings(APP_ENV="development")
    with caplog.at_level(logging.WARNING, logger="lib.settings"):
        mod.log_insecure_defaults()
    assert "JWT_SECRET" in caplog.text


# ---------- 5. Checkout keeps the deploy base path ----------


def _fake_create(captured):
    def fake_create(**kwargs):
        captured.update(kwargs)
        return types.SimpleNamespace(id="cs_base", url="https://checkout.stripe.com/x")

    return fake_create


async def test_checkout_keeps_base_path(client, auth_headers, monkeypatch):
    captured = {}
    monkeypatch.setattr(stripe.checkout.Session, "create", _fake_create(captured))
    headers = await auth_headers(USER)
    r = await client.post(
        "/api/payments/checkout",
        json={"plan_id": "pro_monthly", "origin_url": "https://app.example.com/digicon/"},
        headers=headers,
    )
    assert r.status_code == 200
    assert captured["success_url"].startswith("https://app.example.com/digicon/payment/success")
    assert captured["cancel_url"] == "https://app.example.com/digicon/payment/cancel"
    assert captured["payment_method_types"] == ["card"]


@pytest.mark.parametrize(
    "origin",
    [
        "https://evil.example/digicon",
        "https://app.example.com.evil.example/digicon",
        "http://app.example.com/digicon",
        "https://app.example.com/digicon?next=x",
        "https://app.example.com/../x",
        "javascript:alert(1)",
    ],
)
async def test_checkout_rejects_bad_origin_with_path(client, auth_headers, origin):
    headers = await auth_headers(USER)
    r = await client.post(
        "/api/payments/checkout", json={"plan_id": "pro_monthly", "origin_url": origin}, headers=headers
    )
    assert r.status_code == 400


# ---------- 8. Async Stripe payments ----------


async def test_async_payment_succeeded_grants_pro(client, auth_headers, db):
    await auth_headers(USER)
    await db.payment_transactions.insert_one(
        {"session_id": "cs_async", "user_id": "u1", "plan_id": "pro_monthly",
         "status": "initiated", "payment_status": "pending"}
    )
    payload = json.dumps(
        {
            "id": "evt_async",
            "object": "event",
            "type": "checkout.session.async_payment_succeeded",
            "data": {"object": {"id": "cs_async", "object": "checkout.session", "payment_status": "paid"}},
        }
    ).encode()
    r = await client.post("/api/webhook/stripe", content=payload, headers=_signed(payload))
    assert r.status_code == 200
    assert (await db.users.find_one({"id": "u1"}))["plan"] == "pro"
