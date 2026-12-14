"""
services/activity_service.py
-----------------------------
Activity rows and human activities on a lead.

Every meaningful mutation on a lead writes one consistent activity row.
log_activity only adds the row: the caller commits the change and its
activity together, so they succeed or fail as one (spec §4.1).

touch() moves the lead's clocks: last_activity_at always, first_response_at
once, on the first human touch that counts as a response (a stage move or
a call / email / meeting / WhatsApp; an internal note does not).

Activities (notes table): add (optionally with a next step), edit, soft
delete (spec §4.2, §5).
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy.orm import Session

from app import policies
from app.errors import AppError
from app.models import ActivityLog, Lead, Note
from app.schemas.activities import ActivityCreate, ActivityUpdate
from app.scoping import get_or_404

if TYPE_CHECKING:
    from app.deps import Ctx

DENIAL_MESSAGES = {
    "claim_first": "Claim this lead first. Only its owner or an admin can change it.",
    "not_owner": "This lead belongs to someone else. Only its owner or an admin can change it.",
    "not_author": "Only the person who wrote this, or an admin, can change it.",
    "edit_window_passed": "You can change your entries for 24 hours. Ask an admin to change this one.",
}


def denied(code: str) -> AppError:
    return AppError(403, code, DENIAL_MESSAGES[code])


def log_activity(
    db: Session,
    *,
    lead: Lead,
    action: str,
    actor_id: Optional[str] = None,
    detail: Optional[str] = None,
    meta: Optional[dict[str, Any]] = None,
) -> ActivityLog:
    entry = ActivityLog(
        workspace_id=lead.workspace_id,
        lead_id=lead.id,
        actor_id=actor_id,
        action=action,
        detail=detail,
        meta=dict(meta or {}),
    )
    db.add(entry)
    return entry


def touch(lead: Lead, now: datetime, *, response: bool) -> None:
    lead.last_activity_at = now
    lead.updated_at = now
    if response and lead.first_response_at is None:
        lead.first_response_at = now


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def build_activity(db: Session, ctx: "Ctx", lead: Lead, data: ActivityCreate, now: datetime) -> Note:
    """Check the caller may log on `lead`, add the activity and move the
    lead's clocks. No commit: add_activity and task completion commit it
    together with their other changes."""
    denial = policies.edit_denial(ctx.user, lead)
    if denial:
        raise denied(denial)
    note = Note(
        workspace_id=lead.workspace_id,
        lead_id=lead.id,
        author_id=ctx.user.id,
        kind=data.kind,
        outcome=data.outcome,
        content=data.content.strip(),
        occurred_at=_utc(data.occurred_at) if data.occurred_at else now,
        created_at=now,
    )
    db.add(note)
    touch(lead, now, response=data.kind != "note")
    if data.next_task is not None:
        _add_next_task(db, ctx, lead, data)
    return note


def _add_next_task(db: Session, ctx: "Ctx", lead: Lead, data: ActivityCreate) -> None:
    """The "Set next step" of a logged activity: a task for the lead's owner
    (the caller when the lead has no active owner)."""
    from app.services import task_service  # lazy: task_service imports this module

    spec = data.next_task
    owner = lead.assigned_to if lead.assigned_to is not None and lead.assigned_to.is_active else ctx.user
    task_service.build_task(db, ctx, assignee=owner, lead=lead, title=spec.title, kind=spec.kind,
                            due_at=spec.due_at, due_has_time=spec.due_has_time)


def add_activity(db: Session, ctx: "Ctx", lead_id: object, data: ActivityCreate) -> Note:
    lead = get_or_404(db, Lead, lead_id, ctx, "lead_not_found")
    note = build_activity(db, ctx, lead, data, datetime.now(UTC))
    db.commit()
    db.refresh(note)
    return note


def _editable_note(db: Session, ctx: "Ctx", activity_id: object) -> Note:
    note = get_or_404(db, Note, activity_id, ctx, "activity_not_found")
    if note.deleted_at is not None:
        raise AppError(404, "activity_not_found", "This entry does not exist or was deleted.")
    denial = policies.activity_denial(ctx.user, note, datetime.now(UTC))
    if denial:
        raise denied(denial)
    return note


def update_activity(db: Session, ctx: "Ctx", activity_id: object, data: ActivityUpdate) -> Note:
    note = _editable_note(db, ctx, activity_id)
    sent = data.model_fields_set
    content = data.content.strip() if "content" in sent and data.content is not None else note.content
    outcome = data.outcome if "outcome" in sent else note.outcome
    if not content and (note.kind == "note" or outcome is None):
        raise AppError(422, "validation_error", "Write what happened or pick an outcome.", "content")
    if (content, outcome) != (note.content, note.outcome):
        note.content, note.outcome = content, outcome
        note.edited_at = datetime.now(UTC)
        db.commit()
        db.refresh(note)
    return note


def delete_activity(db: Session, ctx: "Ctx", activity_id: object) -> None:
    """Soft delete: the row stays, the timeline hides it."""
    note = _editable_note(db, ctx, activity_id)
    note.deleted_at = datetime.now(UTC)
    db.commit()
