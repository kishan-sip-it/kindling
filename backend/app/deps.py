"""deps.py: the request context every authenticated route works in.

get_ctx turns the session cookie into Ctx(user, workspace). Identity is
always reloaded from the database, never trusted from the token: a role
change, deactivation or token_version bump takes effect on the next request.

require_csrf is an app-wide dependency (spec §4.1): unsafe methods need the
header `X-Kindling: 1`, which a cross-site form cannot send.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

import jwt
from fastapi import Depends, Request, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import AppError
from app.models import User, UserRole, Workspace
from app.security.sessions import RENEW_BELOW, cookie_name, decode_token, set_session_cookie
from app.services.demo_seed import SANDBOX_CAPS
from app.services.user_service import get_session_user

CSRF_HEADER = "X-Kindling"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# The legacy v1 embed endpoint has no session (so no CSRF risk) and keeps
# working for third-party pages that cannot send the header (spec §4.1).
CSRF_EXEMPT = frozenset({("POST", "/api/public/leads")})

# While must_change_password is set, only these routes work (spec §6.2.5).
PASSWORD_CHANGE_ALLOWED = frozenset(
    {("GET", "/api/me"), ("POST", "/api/me/password"), ("POST", "/api/auth/logout")}
)


@dataclass
class Ctx:
    user: User
    workspace: Workspace

    @property
    def workspace_id(self) -> str:
        return str(self.workspace.id)

    @property
    def is_admin(self) -> bool:
        return self.user.role == UserRole.admin.value


def _not_authenticated() -> AppError:
    return AppError(401, "not_authenticated", "Sign in to continue.")


def _session_expired() -> AppError:
    return AppError(401, "session_expired", "Your session has ended. Sign in again.")


def _route_path(request: Request) -> str:
    route = request.scope.get("route")
    return getattr(route, "path", None) or request.url.path


def require_csrf(request: Request) -> None:
    if request.method in SAFE_METHODS or (request.method, _route_path(request)) in CSRF_EXEMPT:
        return
    if request.headers.get(CSRF_HEADER) != "1":
        raise AppError(403, "csrf_header_missing", "This request is missing the X-Kindling header.")


def get_ctx(request: Request, response: Response, db: Session = Depends(get_db)) -> Ctx:
    token = request.cookies.get(cookie_name())
    if not token:
        raise _not_authenticated()
    try:
        claims = decode_token(token)
    except jwt.PyJWTError:
        raise _not_authenticated() from None

    found = get_session_user(db, claims["sub"])
    if found is None:
        raise _not_authenticated()
    user, workspace = found
    # The token is bound to the workspace it was issued for.
    if str(workspace.id) != str(claims.get("ws")):
        raise _not_authenticated()
    # Logout everywhere, password change or reset raised token_version.
    if claims["tv"] != user.token_version:
        raise _session_expired()
    if not user.is_active:
        raise AppError(403, "account_deactivated", "This account has been deactivated. Ask your admin to turn it back on.")
    now = datetime.now(UTC)
    if workspace.expires_at is not None and workspace.expires_at <= now:
        raise _session_expired()
    if user.must_change_password and (request.method, _route_path(request)) not in PASSWORD_CHANGE_ALLOWED:
        raise AppError(403, "password_change_required", "Choose your own password to continue.")

    # Sliding renewal: a fresh 8 h cookie once less than 2 h remain.
    if datetime.fromtimestamp(claims["exp"], UTC) - now < RENEW_BELOW:
        set_session_cookie(response, user, now)
    return Ctx(user=user, workspace=workspace)


def require_admin(ctx: Ctx = Depends(get_ctx)) -> Ctx:
    """Server-side admin check; the UI hiding admin actions is only a nicety."""
    if not ctx.is_admin:
        raise AppError(403, "admin_only", "Only an admin can do this.")
    return ctx


_CAP_LABELS = {"leads": "leads", "users": "users", "import_rows": "imported rows"}


def enforce_sandbox_cap(ctx: Ctx, kind: str, current: int) -> None:
    """In a demo workspace, refuse to add one more `kind` when `current`
    already reaches its cap (spec §6.3). Real workspaces have no cap."""
    if not ctx.workspace.is_demo:
        return
    cap = SANDBOX_CAPS[kind]
    if current >= cap:
        raise AppError(409, "demo_limit", f"The demo is limited to {cap} {_CAP_LABELS.get(kind, kind)}.")
