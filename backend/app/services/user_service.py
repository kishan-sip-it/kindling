"""services/user_service.py: user creation, authentication, activation.

Every query here is workspace-scoped except the few lookups that must see
all workspaces; each of those says why (spec §4.1).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import hash_password, verify_password
from app.errors import AppError
from app.models import User, UserRole, Workspace
from app.schemas import UserCreate
from app.scoping import get_or_404, scoped

if TYPE_CHECKING:
    from app.deps import Ctx


def normalize_email(email: str) -> str:
    return email.strip().lower()


def email_taken(db: Session, email: str) -> bool:
    # Unscoped on purpose: emails are unique across all workspaces because
    # login is by email (unique index on lower(email)).
    return db.scalar(select(User.id).where(func.lower(User.email) == normalize_email(email))) is not None


def get_session_user(db: Session, user_id: str) -> Optional[tuple[User, Workspace]]:
    # Unscoped on purpose: the session user by id. The caller (deps.get_ctx)
    # then checks that the token's workspace matches the user's workspace.
    row = db.execute(
        select(User, Workspace).join(Workspace, Workspace.id == User.workspace_id).where(User.id == str(user_id))
    ).one_or_none()
    return (row[0], row[1]) if row else None


def authenticate_user(db: Session, email: str, password: str) -> Optional[User]:
    """Verifies credentials only, does NOT check is_active. The router checks
    that separately so a deactivated account gets its own message."""
    # Unscoped on purpose: login by email, before any workspace is known.
    user = db.scalars(select(User).where(User.email == normalize_email(email))).first()
    if not user or not verify_password(password, user.hashed_password):
        return None
    return user


def _insert_user(db: Session, workspace_id: str, email: str, full_name: str, password: str, role: str) -> User:
    if email_taken(db, email):
        raise AppError(409, "email_taken", "A user with this email already exists.", "email")
    user = User(
        workspace_id=workspace_id,
        email=normalize_email(email),  # stored lowercased; unique on lower(email) since 0002
        full_name=full_name,
        hashed_password=hash_password(password),
        role=role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def create_user(db: Session, ctx: "Ctx", data: UserCreate) -> User:
    return _insert_user(db, ctx.workspace_id, data.email, data.full_name, data.password, UserRole(data.role).value)


def create_admin(db: Session, workspace: Workspace, email: str, full_name: str, password: str) -> User:
    """For app.cli create-admin: an active admin in the given workspace."""
    return _insert_user(db, str(workspace.id), email, full_name, password, UserRole.admin.value)


def get_workspace_by_slug(db: Session, slug: str) -> Optional[Workspace]:
    return db.scalars(select(Workspace).where(Workspace.slug == slug)).one_or_none()


def list_users(db: Session, ctx: "Ctx") -> list[User]:
    return list(db.scalars(scoped(db, User, ctx).order_by(User.full_name)))


def set_user_active(db: Session, ctx: "Ctx", target_user_id: object, active: bool) -> User:
    """Deactivate/reactivate an account. Deactivating instead of deleting
    keeps the person's leads, notes and activity history readable."""
    if str(target_user_id) == str(ctx.user.id) and not active:
        raise AppError(400, "cannot_deactivate_self", "You can't deactivate your own account.")
    user = get_or_404(db, User, target_user_id, ctx, "user_not_found")
    user.is_active = active
    db.commit()
    db.refresh(user)
    return user
