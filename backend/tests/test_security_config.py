import importlib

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
