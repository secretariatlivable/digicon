"""Environment-driven settings. Safe to import in development with nothing set;
`validate_settings()` enforces the production requirements (call it at startup)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env before reading anything, so every entry point (server, seed, scripts)
# sees the same environment. Real environment variables win over the file.
load_dotenv(Path(__file__).parent.parent / ".env")

logger = logging.getLogger(__name__)

DEV_JWT_SECRET = "digicon-dev-secret"

APP_ENV: str = os.environ.get("APP_ENV", "development").strip().lower() or "development"
if APP_ENV not in ("production", "development"):
    raise RuntimeError(f"APP_ENV must be 'production' or 'development', got {APP_ENV!r}")
IS_PRODUCTION: bool = APP_ENV == "production"

JWT_SECRET: str = os.environ.get("JWT_SECRET", "" if IS_PRODUCTION else DEV_JWT_SECRET)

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
    if not SUPABASE_URL:
        problems.append("SUPABASE_URL is required")
    if not SUPABASE_ANON_KEY:
        problems.append("SUPABASE_ANON_KEY is required")
    if problems:
        raise RuntimeError("Invalid production configuration: " + "; ".join(problems))


def log_insecure_defaults() -> None:
    """Warn at startup (development) about settings that must never reach production."""
    if JWT_SECRET == DEV_JWT_SECRET:
        logger.warning("JWT_SECRET is the development default; set a real secret before deploying.")
    if "*" in CORS_ORIGINS:
        logger.warning("CORS_ORIGINS contains '*'; set explicit origins before deploying.")
