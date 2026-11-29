"""Compatibility dependency for Supabase-authenticated FastAPI routes.

Token validation and legacy DigiCon session handling are centralized in
backend/lib/auth.py. Supabase bearer tokens are validated against Supabase Auth,
so this module no longer assumes a shared HS256 JWT secret.
"""

from lib.auth import current_user as current_supabase_user

__all__ = ["current_supabase_user"]
