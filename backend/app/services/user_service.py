"""services/user_service.py: sessions, own account, and team admin (invite,
roles, password reset, deactivate with reassignment). Admin actions write
an audit event in the same commit.

Every query here is workspace-scoped except the few lookups that must see
all workspaces; each of those says why (spec §4.1).
"""

from __future__ import annotations

import json
import secrets
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import policies, timeutil
from app.errors import AppError
from app.models import OPEN_STATUSES, Lead, Task, User, UserRole, Workspace
from app.scoping import get_or_404, scoped
from app.security.passwords import (
    PASSWORD_MESSAGES,
    hash_password,
    one_time_password,
    password_problem,
    verify_password,
)
from app.services import audit
from app.services.activity_service import log_activity
from app.services.text import normalize_email

if TYPE_CHECKING:
    from app.deps import Ctx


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


def create_admin(db: Session, workspace: Workspace, email: str, full_name: str, password: str) -> User:
    """For app.cli create-admin: an active admin in the given workspace."""
    return _insert_user(db, str(workspace.id), email, full_name, password, UserRole.admin.value)


def get_workspace_by_slug(db: Session, slug: str) -> Optional[Workspace]:
    return db.scalars(select(Workspace).where(Workspace.slug == slug)).one_or_none()


def active_users_admins_first(db: Session, workspace: Workspace) -> list[User]:
    """For app.cli seed-sample: the workspace's active people, admins first."""
    # Scoped by the workspace given on the command line (no request context).
    return list(db.scalars(
        select(User)
        .where(User.workspace_id == workspace.id, User.is_active.is_(True))
        .order_by(User.role != UserRole.admin.value, User.created_at, User.id)
    ))


# --- Team admin (spec §4.2 Team, §5) ---------------------------------------

DEMO_EMAIL_DOMAIN = "sandbox.invalid"


def demo_email() -> str:
    """A sandbox user's address: never a real one, so a sandbox can neither
    probe nor reserve an address used elsewhere."""
    return f"demo-{secrets.token_hex(6)}@{DEMO_EMAIL_DOMAIN}"


def _now() -> datetime:
    return timeutil.utcnow()


def _workload(db: Session, ctx: "Ctx", now: datetime) -> tuple[dict[str, int], dict[str, int]]:
    """Open (not archived) leads and overdue open tasks per person."""
    open_leads = db.execute(
        scoped(db, Lead, ctx)
        .with_only_columns(Lead.assigned_to_id, func.count())
        .where(Lead.status.in_(OPEN_STATUSES), Lead.archived_at.is_(None), Lead.assigned_to_id.is_not(None))
        .group_by(Lead.assigned_to_id)
    ).all()
    overdue = db.execute(
        scoped(db, Task, ctx)
        .with_only_columns(Task.assignee_id, func.count())
        .where(Task.done_at.is_(None), Task.due_at < now)
        .group_by(Task.assignee_id)
    ).all()
    return {str(k): n for k, n in open_leads}, {str(k): n for k, n in overdue}


def _admin_row(user: User, open_leads: int, overdue_tasks: int) -> dict[str, Any]:
    return {
        "id": str(user.id),
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
        "email": user.email,
        "last_login_at": user.last_login_at,
        "open_leads": open_leads,
        "overdue_tasks": overdue_tasks,
    }


def team_row(db: Session, ctx: "Ctx", user: User) -> dict[str, Any]:
    """One person as an admin sees them on the team list."""
    open_leads, overdue = _workload(db, ctx, _now())
    return _admin_row(user, open_leads.get(str(user.id), 0), overdue.get(str(user.id), 0))


def list_users(db: Session, ctx: "Ctx") -> list[dict[str, Any]]:
    """The team list. Members get {id, full_name, role, is_active}; admins
    also get email, last login and workload (spec §5)."""
    users = list(db.scalars(scoped(db, User, ctx).order_by(User.full_name, User.id)))
    if not policies.team_fields_visible(ctx.user):
        return [
            {"id": str(u.id), "full_name": u.full_name, "role": u.role, "is_active": u.is_active}
            for u in users
        ]
    open_leads, overdue = _workload(db, ctx, _now())
    return [_admin_row(u, open_leads.get(str(u.id), 0), overdue.get(str(u.id), 0)) for u in users]


def _require_team_admin(ctx: "Ctx") -> None:
    if not policies.can_manage_team(ctx.user):
        raise AppError(403, "admin_only", "Only an admin can do this.")


def _other_active_admins(db: Session, ctx: "Ctx", user: User) -> int:
    return db.scalar(
        scoped(db, User, ctx)
        .with_only_columns(func.count())
        .where(User.role == UserRole.admin.value, User.is_active.is_(True), User.id != str(user.id))
    ) or 0


def _check_admin_left(db: Session, ctx: "Ctx", user: User, new_role: str | None, new_active: bool | None) -> None:
    if policies.leaves_no_admin(user, new_role, new_active, _other_active_admins(db, ctx, user)):
        raise AppError(409, "last_admin", "Kindling needs at least one admin.", "role" if new_role else None)


def get_user(db: Session, ctx: "Ctx", user_id: object) -> User:
    return get_or_404(db, User, user_id, ctx, "user_not_found")


def invite(db: Session, ctx: "Ctx", full_name: str, email: str, role: str) -> tuple[User, str]:
    """Add a teammate with a one-time password (16 chars, shown once; they
    must choose their own at first sign-in). In a demo workspace the typed
    address is ignored and password login is off (spec §4.2 Team)."""
    _require_team_admin(ctx)
    name = full_name.strip()
    if not name:
        raise AppError(422, "name_required", "Enter a name.", "full_name")
    demo = bool(ctx.workspace.is_demo)
    if demo:
        from app.deps import enforce_sandbox_cap  # lazy: app.deps imports this module

        total = db.scalar(scoped(db, User, ctx).with_only_columns(func.count())) or 0
        enforce_sandbox_cap(ctx, "users", int(total))
        stored_email = demo_email()
    else:
        stored_email = normalize_email(email)
        if email_taken(db, stored_email):
            raise AppError(409, "email_taken", "A user with this email already exists.", "email")
    password = one_time_password()
    user = User(
        workspace_id=ctx.workspace_id,
        email=stored_email,
        full_name=name,
        hashed_password=hash_password(password),
        role=UserRole(role).value,
        must_change_password=True,
        password_login_enabled=not demo,
    )
    db.add(user)
    db.flush()
    audit.record(db, ctx, "user_invited", user.id, {"role": user.role})
    db.commit()
    db.refresh(user)
    return user, password


def update_user(
    db: Session, ctx: "Ctx", user_id: object, full_name: Optional[str] = None, role: Optional[str] = None
) -> User:
    """Rename or change the role. 409 last_admin if no active admin would be left."""
    _require_team_admin(ctx)
    user = get_user(db, ctx, user_id)
    changes: dict[str, list[Any]] = {}
    if full_name is not None:
        name = full_name.strip()
        if not name:
            raise AppError(422, "name_required", "Enter a name.", "full_name")
        if name != user.full_name:
            changes["full_name"] = [user.full_name, name]
    if role is not None:
        new_role = UserRole(role).value
        if new_role != user.role:
            _check_admin_left(db, ctx, user, new_role, None)
            changes["role"] = [user.role, new_role]
    if not changes:
        return user
    if "full_name" in changes:
        user.full_name = changes["full_name"][1]
    if "role" in changes:
        user.role = changes["role"][1]
    audit.record(db, ctx, "user_updated", user.id, {"changes": changes})
    db.commit()
    db.refresh(user)
    return user


def reset_password(db: Session, ctx: "Ctx", user_id: object) -> str:
    """A new one-time password; signs the person out everywhere at once."""
    _require_team_admin(ctx)
    user = get_user(db, ctx, user_id)
    password = one_time_password()
    user.hashed_password = hash_password(password)
    user.must_change_password = True
    user.token_version = (user.token_version or 0) + 1
    audit.record(db, ctx, "password_reset", user.id)
    db.commit()
    return password


def _reassign_target(db: Session, ctx: "Ctx", user: User, reassign_to: object) -> User:
    target = db.scalars(scoped(db, User, ctx).where(User.id == str(reassign_to))).one_or_none()
    if target is None or not target.is_active or str(target.id) == str(user.id):
        raise AppError(422, "invalid_assignee", "Choose an active person in this workspace.", "reassign_to")
    return target


def deactivate(db: Session, ctx: "Ctx", user_id: object, reassign_to: Optional[object] = None) -> dict[str, int]:
    """Turn an account off: sessions end at once (token_version + 1). With
    `reassign_to`, their open leads (not won/lost, not archived) and open
    tasks move to that person, all in one transaction. Their history stays.
    Returns {reassigned_leads, reassigned_tasks}."""
    _require_team_admin(ctx)
    if str(user_id) == str(ctx.user.id):
        raise AppError(400, "cannot_deactivate_self", "You can't deactivate your own account.")
    user = get_user(db, ctx, user_id)
    _check_admin_left(db, ctx, user, None, False)
    target = _reassign_target(db, ctx, user, reassign_to) if reassign_to is not None else None

    moved_leads = moved_tasks = 0
    if target is not None:
        now = _now()
        leads = db.scalars(
            scoped(db, Lead, ctx).where(
                Lead.assigned_to_id == str(user.id), Lead.status.in_(OPEN_STATUSES), Lead.archived_at.is_(None)
            )
        ).all()
        for lead in leads:
            lead.assigned_to_id = target.id
            lead.updated_at = now
            log_activity(db, lead=lead, action="assigned", actor_id=ctx.user.id,
                         detail=f"Assigned to {target.full_name}",
                         meta={"to_id": str(target.id), "to_name": target.full_name})
        tasks = db.scalars(scoped(db, Task, ctx).where(Task.assignee_id == str(user.id), Task.done_at.is_(None))).all()
        for task in tasks:
            task.assignee_id = target.id
        moved_leads, moved_tasks = len(leads), len(tasks)

    user.is_active = False
    user.token_version = (user.token_version or 0) + 1
    meta: dict[str, Any] = {"reassigned_leads": moved_leads, "reassigned_tasks": moved_tasks}
    if target is not None:
        meta["reassign_to"] = str(target.id)
    audit.record(db, ctx, "user_deactivated", user.id, meta)
    db.commit()
    db.refresh(user)
    return {"reassigned_leads": moved_leads, "reassigned_tasks": moved_tasks}


def reactivate(db: Session, ctx: "Ctx", user_id: object) -> User:
    _require_team_admin(ctx)
    user = get_user(db, ctx, user_id)
    if not user.is_active:
        user.is_active = True
        audit.record(db, ctx, "user_reactivated", user.id)
        db.commit()
        db.refresh(user)
    return user
