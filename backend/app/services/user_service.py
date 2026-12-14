"""services/user_service.py: user creation, authentication, activation.

Every query here is workspace-scoped except the few lookups that must see
all workspaces; each of those says why (spec §4.1).
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models import User, UserRole, Workspace
from app.schemas import UserCreate
from app.scoping import get_or_404, scoped
from app.security.passwords import PASSWORD_MESSAGES, hash_password, password_problem, verify_password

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


def find_login_user(db: Session, email: str) -> Optional[tuple[User, Workspace]]:
    """The account for a login attempt, or None. Checks nothing else: the
    login route verifies the password (or a dummy hash), then is_active."""
    # Unscoped on purpose: login by email, before any workspace is known.
    # lower(email) because the v1 API may still insert mixed-case emails
    # during cutover; the unique index on lower(email) makes this one row.
    row = db.execute(
        select(User, Workspace)
        .join(Workspace, Workspace.id == User.workspace_id)
        .where(func.lower(User.email) == normalize_email(email))
    ).first()
    return (row[0], row[1]) if row else None


def record_login(db: Session, user: User, now: datetime | None = None) -> None:
    user.last_login_at = now or datetime.now(UTC)
    db.commit()


def revoke_sessions(db: Session, user: User) -> None:
    """Sign out everywhere: every token issued before carries the old version."""
    user.token_version = (user.token_version or 0) + 1
    db.commit()


MAX_PREFS_BYTES = 4000


def update_me(
    db: Session,
    user: User,
    full_name: Optional[str] = None,
    timezone: Optional[str] = None,
    prefs: Optional[dict[str, Any]] = None,
) -> User:
    """PATCH /api/me. prefs is merged key by key; a null value removes the key."""
    if full_name is not None:
        name = full_name.strip()
        if not name:
            raise AppError(422, "name_required", "Enter your name.", "full_name")
        user.full_name = name
    if timezone is not None:
        try:
            ZoneInfo(timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise AppError(422, "invalid_timezone", "Choose a time zone from the list.", "timezone") from None
        user.timezone = timezone
    if prefs is not None:
        merged = dict(user.prefs or {})
        for key, value in prefs.items():
            if value is None:
                merged.pop(key, None)
            else:
                merged[key] = value
        if len(json.dumps(merged)) > MAX_PREFS_BYTES:
            raise AppError(422, "prefs_too_large", "These preferences are too large to save.", "prefs")
        user.prefs = merged
    db.commit()
    db.refresh(user)
    return user


def change_password(db: Session, user: User, current_password: str, new_password: str) -> User:
    """Own password change. Revokes every other session (token_version + 1)
    and clears must_change_password; the caller re-issues the cookie."""
    if not verify_password(current_password, user.hashed_password):
        raise AppError(422, "wrong_password", "Your current password is not right.", "current_password")
    problem = password_problem(new_password)
    if problem:
        raise AppError(422, problem, PASSWORD_MESSAGES[problem], "new_password")
    if new_password == current_password:
        # A one-time password is known to the admin who generated it.
        raise AppError(422, "same_password", "Choose a password different from the current one.", "new_password")
    user.hashed_password = hash_password(new_password)
    user.must_change_password = False
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    db.refresh(user)
    return user


def _insert_user(db: Session, workspace_id: str, email: str, full_name: str, password: str, role: str) -> User:
    if email_taken(db, email):
        raise AppError(409, "email_taken", "A user with this email already exists.", "email")
    if password_problem(password) == "too_long":
        raise AppError(422, "too_long", PASSWORD_MESSAGES["too_long"], "password")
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
