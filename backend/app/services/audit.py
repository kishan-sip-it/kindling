"""services/audit.py: audit events for admin actions (Team page, spec §2.2 S9).

record() only adds the row: the caller commits it together with the change
it describes, so both succeed or fail as one (like log_activity).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import AuditEvent, User
from app.scoping import scoped

if TYPE_CHECKING:
    from app.deps import Ctx

MAX_ACTION_LENGTH = 40  # audit_events.action is varchar(40)


def record(
    db: Session,
    ctx: "Ctx",
    action: str,
    target_user_id: str | None = None,
    meta: dict[str, Any] | None = None,
) -> AuditEvent:
    if not action or len(action) > MAX_ACTION_LENGTH:
        raise ValueError(f"audit action must be 1 to {MAX_ACTION_LENGTH} characters")
    event = AuditEvent(
        workspace_id=ctx.workspace_id,
        actor_id=ctx.user.id,
        action=action,
        target_user_id=str(target_user_id) if target_user_id is not None else None,
        meta=dict(meta or {}),
    )
    db.add(event)
    return event


def list_events(db: Session, ctx: "Ctx", page: int, page_size: int) -> tuple[list[dict[str, Any]], int]:
    """The workspace's audit events, newest first, with actor and target as
    {id, full_name} (null when the person no longer exists)."""
    base = scoped(db, AuditEvent, ctx)
    total = db.scalar(base.with_only_columns(func.count()).order_by(None)) or 0
    events = db.scalars(
        base.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    ids = {str(e.actor_id) for e in events if e.actor_id} | {str(e.target_user_id) for e in events if e.target_user_id}
    people = {str(u.id): u for u in db.scalars(scoped(db, User, ctx).where(User.id.in_(ids)))} if ids else {}

    def brief(user_id: Any) -> dict[str, Any] | None:
        user = people.get(str(user_id)) if user_id else None
        return {"id": str(user.id), "full_name": user.full_name} if user else None

    items = [
        {
            "id": str(e.id),
            "action": e.action,
            "actor": brief(e.actor_id),
            "target": brief(e.target_user_id),
            "meta": e.meta or {},
            "created_at": e.created_at,
        }
        for e in events
    ]
    return items, total
