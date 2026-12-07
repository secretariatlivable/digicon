"""Environment-driven settings. Safe to import in development with nothing set;
`validate_settings()` enforces the production requirements (call it at startup)."""

import os

DEV_JWT_SECRET = "digicon-dev-secret"

APP_ENV: str = os.environ.get("APP_ENV", "development").strip().lower() or "development"
IS_PRODUCTION: bool = APP_ENV == "production"

JWT_SECRET: str = os.environ.get("JWT_SECRET", "" if IS_PRODUCTION else DEV_JWT_SECRET)

_cors_raw = os.environ.get("CORS_ORIGINS", "" if IS_PRODUCTION else "*")
CORS_ORIGINS: list[str] = [o.strip() for o in _cors_raw.split(",") if o.strip()]
FRONTEND_ORIGINS: list[str] = CORS_ORIGINS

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
    if not SUPABASE_URL:
        problems.append("SUPABASE_URL is required")
    if not SUPABASE_ANON_KEY:
        problems.append("SUPABASE_ANON_KEY is required")
    if problems:
        raise RuntimeError("Invalid production configuration: " + "; ".join(problems))
