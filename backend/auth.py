"""Firebase sign-in checks for the endpoints that cost money or hold user data.

The browser sends the Firebase ID token as ``Authorization: Bearer <token>``. It is verified
against Google's public keys, so no Firebase service account is needed.

``FIREBASE_PROJECT_ID`` turns the check on. Without it, local development stays open, while on
Cloud Run every protected request is refused rather than silently left public.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass

import jwt
from fastapi import Request

from config import get_setting

logger = logging.getLogger("khazana.auth")

JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
_jwks_client = jwt.PyJWKClient(JWKS_URL, cache_keys=True, lifespan=3600, timeout=10)


class AuthError(Exception):
    def __init__(self, status: int, message: str, code: str):
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code


@dataclass(frozen=True)
class User:
    uid: str
    email: str | None = None


def _on_cloud_run() -> bool:
    return bool(os.environ.get("K_SERVICE"))


def _decode(token: str, project_id: str) -> dict:
    checks = {
        "audience": project_id,
        "issuer": f"https://securetoken.google.com/{project_id}",
        "options": {"require": ["exp", "iat", "aud", "iss", "sub"]},
    }
    # The local Auth emulator issues unsigned tokens. Never accepted on Cloud Run.
    if get_setting("FIREBASE_AUTH_EMULATOR_HOST") and not _on_cloud_run():
        options = {**checks["options"], "verify_signature": False, "verify_exp": True, "verify_aud": True, "verify_iss": True}
        return jwt.decode(token, audience=checks["audience"], issuer=checks["issuer"], options=options, leeway=10)
    key = _jwks_client.get_signing_key_from_jwt(token).key
    return jwt.decode(token, key, algorithms=["RS256"], leeway=10, **checks)


def require_user(request: Request) -> User | None:
    """FastAPI dependency: the signed-in user, or ``None`` when sign-in is off locally."""
    project_id = get_setting("FIREBASE_PROJECT_ID")
    if not project_id:
        if _on_cloud_run():
            raise AuthError(503, "Sign-in is not configured on the server.", "INTERNAL_ERROR")
        return None

    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise AuthError(401, "Sign in to use this feature.", "UNAUTHENTICATED")
    try:
        claims = _decode(token.strip(), project_id)
    except jwt.PyJWKClientConnectionError as exc:
        logger.warning("Could not fetch Firebase signing keys: %s", type(exc).__name__)
        raise AuthError(503, "Sign-in could not be checked. Try again shortly.", "INTERNAL_ERROR") from exc
    except jwt.PyJWTError as exc:
        logger.info("Rejected ID token: %s", type(exc).__name__)
        raise AuthError(401, "Your sign-in has expired. Sign in again.", "UNAUTHENTICATED") from exc
    uid = claims.get("sub")
    if not isinstance(uid, str) or not uid:
        raise AuthError(401, "Your sign-in has expired. Sign in again.", "UNAUTHENTICATED")
    return User(uid=uid, email=claims.get("email"))
