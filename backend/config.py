"""Central configuration access for the Khazana AI backend.

Values come from ``backend/.env`` (loaded with python-dotenv) and are overridden by
real environment variables. Nothing here logs or prints secret values.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import dotenv_values

ENV_PATH = Path(__file__).with_name(".env")

_file_settings: dict[str, str | None] = dotenv_values(ENV_PATH) if ENV_PATH.exists() else {}


def get_setting(key: str, default: str | None = None) -> str | None:
    """Return a trimmed setting from the environment, then ``backend/.env``, then ``default``."""
    raw = os.environ.get(key)
    if raw is None:
        raw = _file_settings.get(key)
    if raw is None:
        return default
    cleaned = str(raw).strip()
    return cleaned or default


def get_int_setting(key: str, default: int, *, minimum: int, maximum: int) -> int:
    raw = get_setting(key)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(minimum, min(maximum, value))


def get_float_setting(key: str, default: float, *, minimum: float, maximum: float) -> float:
    raw = get_setting(key)
    if raw is None:
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    return max(minimum, min(maximum, value))


def get_list_setting(key: str, default: list[str]) -> list[str]:
    """Parse a comma-separated setting into a list of non-empty trimmed strings."""
    raw = get_setting(key)
    if raw is None:
        return list(default)
    items = [item.strip() for item in raw.split(",")]
    return [item for item in items if item] or list(default)


def get_bool_setting(key: str, default: bool) -> bool:
    raw = get_setting(key)
    if raw is None:
        return default
    return raw.lower() in ("1", "true", "yes", "on")


# Backwards-compatible mapping used by older call sites (``settings.get(...)``).
settings: dict[str, str | None] = dict(_file_settings)
