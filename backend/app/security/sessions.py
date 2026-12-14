"""sessions.py: the session cookie and the signed token inside it (spec §6.2.2).

PyJWT HS256 with claims sub (user id), ws (workspace id), tv (the user's
token_version), iat and exp; 8 h lifetime, renewed by deps.get_ctx when
less than RENEW_BELOW remains. Raising users.token_version revokes every
token issued before (logout everywhere, password change, deactivation).

Cookie `__Host-kindling_session; Path=/; Secure; HttpOnly; SameSite=Lax`.
In APP_ENV test/development (plain http) it is `kindling_session` without
Secure, because the __Host- prefix requires Secure.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

import jwt
from starlette.responses import Response

from app.config import LOCAL_ENVS, get_settings

if TYPE_CHECKING:
    from app.models import User

ALGORITHM = "HS256"
LIFETIME = timedelta(hours=8)
RENEW_BELOW = timedelta(hours=2)
REQUIRED_CLAIMS = ["exp", "sub", "tv"]


def _local() -> bool:
    return get_settings().app_env in LOCAL_ENVS


def cookie_name() -> str:
    return "kindling_session" if _local() else "__Host-kindling_session"


def issue_token(user: "User", now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    claims = {
        "sub": str(user.id),
        "ws": str(user.workspace_id),
        "tv": int(user.token_version or 0),
        "iat": int(now.timestamp()),
        "exp": int((now + LIFETIME).timestamp()),
    }
    return jwt.encode(claims, get_settings().jwt_secret_key, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    """Claims of a valid, unexpired token; raises jwt.PyJWTError otherwise."""
    return jwt.decode(
        token,
        get_settings().jwt_secret_key,
        algorithms=[ALGORITHM],
        options={"require": REQUIRED_CLAIMS},
    )


def set_session_cookie(response: Response, user: "User", now: datetime | None = None) -> None:
    response.set_cookie(
        cookie_name(),
        issue_token(user, now),
        max_age=int(LIFETIME.total_seconds()),
        path="/",
        secure=not _local(),
        httponly=True,
        samesite="lax",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(cookie_name(), path="/", secure=not _local(), httponly=True, samesite="lax")
