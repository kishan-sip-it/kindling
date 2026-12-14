"""services/audit.py: audit events for admin actions (Team page, spec §2.2 S9).

record() only adds the row: the caller commits it together with the change
it describes, so both succeed or fail as one (like log_activity).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from sqlalchemy.orm import Session

from app.models import AuditEvent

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
