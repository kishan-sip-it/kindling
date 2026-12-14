"""deps.py: the request context every authenticated route works in.

get_ctx turns the session token into Ctx(user, workspace). Identity is
always reloaded from the database, never trusted from the token: a role
change or deactivation takes effect on the next request. K4 swaps the token
source from the Authorization header to the session cookie.
"""

from __future__ import annotations

from dataclasses import dataclass

import jwt
from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import decode_access_token, oauth2_scheme
from app.database import get_db
from app.errors import AppError
from app.models import User, UserRole, Workspace
from app.services.user_service import get_session_user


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


def _not_authenticated() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "not_authenticated", "message": "Sign in to continue."},
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_ctx(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> Ctx:
    try:
        claims = decode_access_token(token)
    except jwt.PyJWTError:
        raise _not_authenticated() from None

    found = get_session_user(db, claims["sub"])
    if found is None:
        raise _not_authenticated()
    user, workspace = found
    # The token is bound to the workspace it was issued for.
    if str(workspace.id) != str(claims["ws"]):
        raise _not_authenticated()
    if not user.is_active:
        raise AppError(403, "account_deactivated", "This account has been deactivated. Contact an admin.")
    return Ctx(user=user, workspace=workspace)


def require_admin(ctx: Ctx = Depends(get_ctx)) -> Ctx:
    """Server-side admin check; the UI hiding admin actions is only a nicety."""
    if not ctx.is_admin:
        raise AppError(403, "admin_only", "Only an admin can do this.")
    return ctx
