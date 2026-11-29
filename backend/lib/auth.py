import hashlib
import hmac
import os
import uuid
from functools import lru_cache
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
import jwt
from jwt import PyJWKClient
from fastapi import Depends, HTTPException, Request, Response

from lib.db import db

SECRET = os.environ.get("JWT_SECRET", "digicon-dev-secret")
COOKIE = "digicon_session"
ALGO = "HS256"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = (
    os.environ.get("SUPABASE_PUBLISHABLE_KEY")
    or os.environ.get("SUPABASE_ANON_KEY", "")
)
# Backward-compatible name for existing request headers.
SUPABASE_ANON_KEY = SUPABASE_PUBLISHABLE_KEY
SUPABASE_JWKS_URL = os.environ.get(
    "SUPABASE_JWKS_URL",
    f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json" if SUPABASE_URL else "",
)
SUPABASE_JWT_ISSUER = os.environ.get(
    "SUPABASE_JWT_ISSUER",
    f"{SUPABASE_URL}/auth/v1" if SUPABASE_URL else "",
)
SUPABASE_JWT_AUDIENCE = os.environ.get("SUPABASE_JWT_AUDIENCE", "authenticated")

FREE_LIMITS = {"cards": 1}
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
        {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=30)}, SECRET, algorithm=ALGO
    )
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="lax", secure=False, max_age=60 * 60 * 24 * 30, path="/"
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/")


@lru_cache(maxsize=1)
def _jwks_client() -> Optional[PyJWKClient]:
    if not SUPABASE_JWKS_URL:
        return None
    return PyJWKClient(SUPABASE_JWKS_URL, cache_keys=True, cache_jwk_set=True, lifespan=300, timeout=10)


def _verified_supabase_subject(access_token: str) -> Optional[str]:
    """Verify asymmetric Supabase JWTs when JWKS is configured.

    The Auth /user endpoint remains the compatibility fallback for projects
    still using symmetric signing keys or while key configuration is pending.
    """
    client = _jwks_client()
    if client is None:
        return None
    try:
        signing_key = client.get_signing_key_from_jwt(access_token)
        claims = jwt.decode(
            access_token,
            signing_key.key,
            algorithms=["RS256", "ES256"],
            audience=SUPABASE_JWT_AUDIENCE,
            issuer=SUPABASE_JWT_ISSUER,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
        subject = claims.get("sub")
        return str(subject) if subject else None
    except (jwt.PyJWTError, RuntimeError, ValueError):
        return None


async def _supabase_user(access_token: str) -> Optional[dict[str, Any]]:
    """Validate a Supabase access token using Supabase Auth itself.

    This avoids making assumptions about the project's JWT signing algorithm or
    signing-key rotation. The access token is never decoded or trusted locally.
    """
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None

    # Validate locally against the project's asymmetric signing keys when
    # configured. The Auth endpoint below remains a safe fallback and also
    # supplies the user metadata required by DigiCon's user mirror.
    verified_subject = _verified_supabase_subject(access_token)

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={
                    "apikey": SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {access_token}",
                },
            )
        if response.status_code != 200:
            return None
        data = response.json()
    except (httpx.HTTPError, ValueError):
        return None

    user_id = data.get("id")
    if verified_subject and user_id and str(user_id) != verified_subject:
        return None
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


async def optional_user(request: Request) -> Optional[dict[str, Any]]:
    # Legacy cookie support remains for existing backend-only sessions.
    token = request.cookies.get(COOKIE)
    if token:
        try:
            payload = jwt.decode(token, SECRET, algorithms=[ALGO])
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
