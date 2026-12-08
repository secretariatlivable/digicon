"""In-process test harness: FastAPI app + mongomock, no live server or real MongoDB."""
import os

# Must be set before lib.db / lib.settings are imported.
os.environ["MONGO_URL"] = "mongodb://localhost:27017"
os.environ["DB_NAME"] = "digicon_test"
os.environ["JWT_SECRET"] = "test-secret-0123456789-abcdefghijklmnop"  # >= 32 bytes
# lib.settings loads backend/.env without overriding existing vars, so pin these explicitly
# to keep the suite independent of a developer's local .env.
os.environ["APP_ENV"] = "development"
os.environ["CORS_ORIGINS"] = "https://app.example.com"
os.environ["FRONTEND_ORIGINS"] = "https://app.example.com"
os.environ["STRIPE_API_KEY"] = "sk_test_x"
os.environ["STRIPE_WEBHOOK_SECRET"] = "whsec_test"
os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_ANON_KEY"] = ""

import importlib  # noqa: E402

import jwt  # noqa: E402
import httpx  # noqa: E402
import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import lib.db  # noqa: E402

lib.db.client = AsyncMongoMockClient()
lib.db.db = lib.db.client[os.environ["DB_NAME"]]

import server  # noqa: E402  (imports routers, which bind lib.db.db)
from lib import settings  # noqa: E402
from lib.auth import ALGO, COOKIE  # noqa: E402


@pytest_asyncio.fixture
async def db():
    from lib.db import db as _db

    names = await _db.list_collection_names()
    for name in names:
        await _db[name].delete_many({})
    yield _db
    for name in await _db.list_collection_names():
        await _db[name].delete_many({})


@pytest_asyncio.fixture
async def client(db):
    transport = httpx.ASGITransport(app=server.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
def auth_headers(db):
    async def _make(user: dict) -> dict:
        await db.users.insert_one(dict(user))
        token = jwt.encode({"sub": user["id"]}, settings.JWT_SECRET, algorithm=ALGO)
        return {"Cookie": f"{COOKIE}={token}"}

    return _make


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


PRODUCTION_ENV = {
    "APP_ENV": "production",
    "JWT_SECRET": "a-real-production-secret-0123456789",
    "CORS_ORIGINS": "https://app.example.com",
    "FRONTEND_ORIGINS": "https://app.example.com",
    "SUPABASE_URL": "https://x.supabase.co",
    "SUPABASE_ANON_KEY": "anon",
    "PUBLIC_APP_URL": "https://app.example.com",
}
