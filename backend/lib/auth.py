import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
import jwt
from fastapi import Depends, HTTPException, Request, Response

from lib import settings
from lib.db import db

COOKIE = "digicon_session"
ALGO = "HS256"

FREE_LIMITS = {"cards": 2}
PAID_FEATURES = {"analytics", "export", "wallet", "landing_pwa", "crm_pipeline", "multi_card"}


def hash_password(password: str) -> str:
    salt = uuid.uuid4().hex
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    salt, _, digest = (stored or "").partition("$")
    if not salt or not digest:
        return False
    check = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return hmac.compare_digest(check, digest)


def set_session_cookie(response: Response, user_id: str) -> None:
    token = jwt.encode(
        {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=30)}, settings.JWT_SECRET, algorithm=ALGO
    )
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="lax", secure=settings.IS_PRODUCTION, max_age=60 * 60 * 24 * 30, path="/"
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/")


async def _supabase_user(access_token: str) -> Optional[dict[str, Any]]:
    """Validate a Supabase access token using Supabase Auth itself.

    This avoids making assumptions about the project's JWT signing algorithm or
    signing-key rotation. The access token is never decoded or trusted locally.
    """
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        return None

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{settings.SUPABASE_URL}/auth/v1/user",
                headers={
                    "apikey": settings.SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {access_token}",
                },
            )
        if response.status_code != 200:
            return None
        data = response.json()
    except (httpx.HTTPError, ValueError):
        return None

    user_id = data.get("id")
    email = (data.get("email") or "").strip().lower()
    if not user_id or not email:
        return None

    metadata = data.get("user_metadata") or {}
    existing = await db.users.find_one({"id": user_id})
    if existing:
        return existing

    now = datetime.now(timezone.utc)
    user = {
        "id": user_id,
        "email": email,
        "name": str(metadata.get("full_name") or metadata.get("name") or "").strip(),
        "password": "",
        "role": "user",
        "plan": "free",
        "title": "",
        "company": str(metadata.get("company_name") or "").strip(),
        "phone": "",
        "avatar_url": "",
        "networking_goal": "",
        "onboarded": False,
        "created_at": now,
    }
    await db.users.insert_one(user)
    return user


def legacy_auth_enabled() -> bool:
    """Legacy email/password + cookie sessions exist only for local development.

    Everywhere else Supabase Auth is the only way in: the legacy endpoints 404 and the
    legacy cookie is ignored.
    """
    return settings.APP_ENV == "development"


async def optional_user(request: Request) -> Optional[dict[str, Any]]:
    # Legacy cookie sessions: development only (see legacy_auth_enabled).
    token = request.cookies.get(COOKIE) if legacy_auth_enabled() else None
    if token:
        try:
            payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[ALGO])
            user = await db.users.find_one({"id": payload.get("sub")})
            if user:
                return user
        except jwt.PyJWTError:
            pass

    # Browser sessions now use Supabase Auth. Validate the bearer token with
    # Supabase before creating/looking up the matching backend data mirror.
    authorization = request.headers.get("Authorization", "")
    scheme, _, access_token = authorization.partition(" ")
    if scheme.lower() == "bearer" and access_token.strip():
        return await _supabase_user(access_token.strip())

    return None


async def current_user(user: Optional[dict[str, Any]] = Depends(optional_user)) -> dict[str, Any]:
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


async def current_admin(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if user.get("role") != "super_admin":
        raise HTTPException(status_code=403, detail="Super admin access required")
    return user


def is_paid(user: dict[str, Any]) -> bool:
    return user.get("plan", "free") in ("pro", "business")


def require_feature(user: dict[str, Any], feature: str) -> None:
    """Server-side plan enforcement — never trust the client."""
    if feature in PAID_FEATURES and not is_paid(user):
        raise HTTPException(status_code=402, detail=f"Upgrade required to use: {feature}")


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user.get("name", ""),
        "role": user.get("role", "user"),
        "plan": user.get("plan", "free"),
        "title": user.get("title", ""),
        "company": user.get("company", ""),
        "phone": user.get("phone", ""),
        "avatar_url": user.get("avatar_url", ""),
        "networking_goal": user.get("networking_goal", ""),
        "onboarded": bool(user.get("onboarded", False)),
    }
