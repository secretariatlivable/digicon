"""Environment-driven settings. Safe to import in development with nothing set;
`validate_settings()` enforces the production requirements (call it at startup)."""

import logging
import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env before reading anything, so every entry point (server, seed, scripts)
# sees the same environment. Real environment variables win over the file.
load_dotenv(Path(__file__).parent.parent / ".env")

logger = logging.getLogger(__name__)

# Former public development default. Still rejected in production and warned about in
# development, but never used as a fallback any more.
DEV_JWT_SECRET = "digicon-dev-secret"

APP_ENV: str = os.environ.get("APP_ENV", "development").strip().lower() or "development"
if APP_ENV not in ("production", "development"):
    raise RuntimeError(f"APP_ENV must be 'production' or 'development', got {APP_ENV!r}")
IS_PRODUCTION: bool = APP_ENV == "production"

_jwt_env = os.environ.get("JWT_SECRET", "").strip()
# Development without JWT_SECRET: a random per-process secret, so legacy dev cookies can never
# be forged from a value published in the repo (they simply stop working across restarts).
JWT_SECRET_GENERATED: bool = not _jwt_env and not IS_PRODUCTION
JWT_SECRET: str = _jwt_env or (secrets.token_hex(32) if JWT_SECRET_GENERATED else "")

_cors_raw = os.environ.get("CORS_ORIGINS", "" if IS_PRODUCTION else "*")
CORS_ORIGINS: list[str] = [o.strip() for o in _cors_raw.split(",") if o.strip()]


def _origins(raw: str) -> list[str]:
    return [o.strip().rstrip("/") for o in raw.split(",") if o.strip().rstrip("/")]


_frontend_raw = os.environ.get("FRONTEND_ORIGINS")
if _frontend_raw is not None and _frontend_raw.strip():
    FRONTEND_ORIGINS: list[str] = _origins(_frontend_raw)
else:
    FRONTEND_ORIGINS = [o for o in _origins(_cors_raw) if o != "*"]
    if not FRONTEND_ORIGINS and not IS_PRODUCTION:
        FRONTEND_ORIGINS = ["http://localhost:3000"]

# Where the SPA is served (origin + deploy base path, e.g. https://example.github.io/digicon).
# Public links that leave the API — the QR code target — are built from this, never from the
# API's own host.
PUBLIC_APP_URL: str = os.environ.get(
    "PUBLIC_APP_URL", "" if IS_PRODUCTION else "http://localhost:3000"
).strip().rstrip("/")

SUPABASE_URL: str = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY: str = os.environ.get("SUPABASE_ANON_KEY", "")


def validate_settings() -> None:
    """Raise RuntimeError naming every problem. No-op outside production."""
    if not IS_PRODUCTION:
        return
    problems: list[str] = []
    if not JWT_SECRET:
        problems.append("JWT_SECRET is required")
    elif JWT_SECRET == DEV_JWT_SECRET:
        problems.append("JWT_SECRET must not be the development default")
    if not CORS_ORIGINS:
        problems.append("CORS_ORIGINS is required")
    elif "*" in CORS_ORIGINS:
        problems.append("CORS_ORIGINS must not contain '*'")
    if not FRONTEND_ORIGINS:
        problems.append("FRONTEND_ORIGINS is required")
    elif "*" in FRONTEND_ORIGINS:
        problems.append("FRONTEND_ORIGINS must not contain '*'")
    if not PUBLIC_APP_URL:
        problems.append("PUBLIC_APP_URL is required")
    elif not PUBLIC_APP_URL.startswith("https://"):
        problems.append("PUBLIC_APP_URL must be an https:// URL")
    if not SUPABASE_URL:
        problems.append("SUPABASE_URL is required")
    if not SUPABASE_ANON_KEY:
        problems.append("SUPABASE_ANON_KEY is required")
    if problems:
        raise RuntimeError("Invalid production configuration: " + "; ".join(problems))


def log_insecure_defaults() -> None:
    """Warn at startup (development) about settings that must never reach production."""
    if JWT_SECRET_GENERATED:
        logger.warning(
            "JWT_SECRET is not set; using a random per-process development secret. "
            "Set a real secret before deploying."
        )
    elif JWT_SECRET == DEV_JWT_SECRET:
        logger.warning("JWT_SECRET is the old public development default; set a real secret.")
    if "*" in CORS_ORIGINS:
        logger.warning("CORS_ORIGINS contains '*'; set explicit origins before deploying.")
