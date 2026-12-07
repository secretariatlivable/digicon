import importlib
import logging

import pytest

from lib import settings


@pytest.fixture
def reload_settings(monkeypatch):
    """Reload lib.settings under patched env; restore the original module state afterwards."""

    def _reload(**env):
        for key, value in env.items():
            monkeypatch.setenv(key, value)
        return importlib.reload(settings)

    yield _reload
    monkeypatch.undo()
    importlib.reload(settings)


def test_validate_settings_rejects_default_secret_in_production(reload_settings):
    mod = reload_settings(
        APP_ENV="production",
        JWT_SECRET="digicon-dev-secret",
        CORS_ORIGINS="https://app.example.com",
        SUPABASE_URL="https://x.supabase.co",
        SUPABASE_ANON_KEY="anon",
    )
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        mod.validate_settings()


def test_validate_settings_rejects_wildcard_cors_in_production(reload_settings):
    mod = reload_settings(
        APP_ENV="production",
        JWT_SECRET="a-real-secret",
        CORS_ORIGINS="*",
        SUPABASE_URL="https://x.supabase.co",
        SUPABASE_ANON_KEY="anon",
    )
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        mod.validate_settings()


async def test_status_scaffold_removed(client):
    resp = await client.get("/api/status")
    assert resp.status_code == 404


async def test_free_user_can_create_second_card_but_not_third(client, auth_headers):
    headers = await auth_headers(
        {"id": "u-free", "email": "free@example.com", "name": "Free", "role": "user", "plan": "free"}
    )
    statuses = []
    for i in range(3):
        resp = await client.post("/api/cards", json={"name": f"Free User {i}", "label": f"Card {i}"}, headers=headers)
        statuses.append(resp.status_code)
    assert statuses == [200, 200, 402]


def test_invalid_app_env_fails_closed(reload_settings):
    with pytest.raises(RuntimeError, match="APP_ENV"):
        reload_settings(APP_ENV="prod")


def test_settings_load_dotenv_before_reading_env(reload_settings, monkeypatch, tmp_path):
    """APP_ENV set only in backend/.env must still make IS_PRODUCTION true (seed.py guard)."""
    import dotenv

    env_file = tmp_path / ".env"
    env_file.write_text("APP_ENV=production\n")
    real_load = dotenv.load_dotenv
    monkeypatch.setattr(dotenv, "load_dotenv", lambda *a, **k: real_load(env_file))
    monkeypatch.delenv("APP_ENV")
    mod = reload_settings()
    assert mod.IS_PRODUCTION is True


async def test_startup_warns_about_insecure_dev_defaults(client, caplog):
    import server

    with caplog.at_level(logging.WARNING, logger="lib.settings"):
        async with server.app.router.lifespan_context(server.app):
            pass
    text = caplog.text
    assert "CORS_ORIGINS" in text


def test_dev_default_secret_warns(reload_settings, caplog):
    mod = reload_settings(JWT_SECRET="digicon-dev-secret")
    with caplog.at_level(logging.WARNING, logger="lib.settings"):
        mod.log_insecure_defaults()
    assert "JWT_SECRET" in caplog.text
