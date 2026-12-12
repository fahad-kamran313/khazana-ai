"""Supabase client for the Khazana AI backend.

The client is created lazily on first use so that importing the application (for
example in tests) does not require Supabase credentials. Tests replace
``main.supabase`` with an in-memory mock.
"""

from __future__ import annotations

from typing import Any

from supabase import create_client

from config import get_setting, settings

__all__ = ["settings", "supabase", "ConfigurationError"]


class ConfigurationError(RuntimeError):
    """Raised when a required backend setting is missing."""


class _LazySupabaseClient:
    """Proxy that builds the real Supabase client the first time it is used."""

    def __init__(self) -> None:
        self._client: Any | None = None

    def _get(self) -> Any:
        if self._client is None:
            url = get_setting("SUPABASE_URL")
            key = get_setting("SUPABASE_SECRET_KEY") or get_setting("SUPABASE_SERVICE_ROLE_KEY")
            if not url or not key:
                raise ConfigurationError(
                    "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY "
                    "in backend/.env (see backend/.env.example)."
                )
            self._client = create_client(url, key)
        return self._client

    def __getattr__(self, name: str) -> Any:
        return getattr(self._get(), name)


supabase: Any = _LazySupabaseClient()
