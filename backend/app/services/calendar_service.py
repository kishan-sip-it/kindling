"""services/calendar_service.py: the private iCal feed and one task as .ics
(spec §4.2 calendar, S7, M10).

The feed URL carries a random 256-bit token. Only its SHA-256 is stored
(users.calendar_token_hash), so the URL is shown once; asking for a new one
replaces the hash and the old URL stops working (404). The feed has no
session: it holds the owner's open tasks due from 7 days ago to 60 days
ahead. A deactivated person or an expired sandbox gets 404.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.deps import Ctx
from app.errors import AppError
from app.models import Lead, Task, User, Workspace
from app.scoping import get_or_404, scoped
from app.services import ics

FEED_PAST = timedelta(days=7)
FEED_AHEAD = timedelta(days=60)
TOKEN_BYTES = 32


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def rotate_token(db: Session, user: User) -> str:
    """A new feed token for `user`; the previous one stops working. Commits."""
    token = secrets.token_urlsafe(TOKEN_BYTES)
    user.calendar_token_hash = _hash(token)
    db.commit()
    return token


def _feed_owner(db: Session, token: str, now: datetime) -> Optional[Ctx]:
    # Unscoped on purpose (spec §4.1): the feed has no session, so the
    # person is found by the hash of the token in the URL.
    row = db.execute(
        select(User, Workspace)
        .join(Workspace, Workspace.id == User.workspace_id)
        .where(User.calendar_token_hash == _hash(token))
    ).one_or_none()
    if row is None:
        return None
    user, workspace = row
    if not user.is_active or (workspace.expires_at is not None and workspace.expires_at <= now):
        return None
    return Ctx(user=user, workspace=workspace)


def _lead_names(db: Session, ctx: Ctx, tasks: list[Task]) -> dict[str, str]:
    ids = {str(t.lead_id) for t in tasks if t.lead_id}
    if not ids:
        return {}
    return {str(lead.id): lead.name for lead in db.scalars(scoped(db, Lead, ctx).where(Lead.id.in_(ids)))}


def feed(db: Session, token: str, now: datetime) -> str:
    ctx = _feed_owner(db, token, now)
    if ctx is None:
        raise AppError(404, "calendar_not_found", "This calendar link is not valid any more.")
    tasks = list(db.scalars(
        scoped(db, Task, ctx)
        .where(Task.assignee_id == ctx.user.id, Task.done_at.is_(None),
               Task.due_at >= now - FEED_PAST, Task.due_at <= now + FEED_AHEAD)
        .options(selectinload(Task.assignee))
        .order_by(Task.due_at, Task.id)
    ))
    return ics.render(tasks, _lead_names(db, ctx, tasks), now, f"Kindling: {ctx.user.full_name}")


def task_ics(db: Session, ctx: Ctx, task_id: object, now: datetime) -> str:
    task = get_or_404(db, Task, task_id, ctx, "task_not_found")
    return ics.render([task], _lead_names(db, ctx, [task]), now, "Kindling")
