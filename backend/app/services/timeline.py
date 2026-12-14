"""services/timeline.py: one merged, newest-first history of a lead (spec §4.2).

Item types:
  activity  a human entry from the notes table (note, call, email, meeting,
            WhatsApp), at = occurred_at; soft-deleted ones are hidden
  event     a system row from activity_log (created, stage moves, assignment,
            edits, archive), at = created_at
  task_done a completed task on the lead, at = done_at, actor = its assignee
            (a reopened task drops out again)

Paging: `before` returns items strictly older than it; `next_before` is the
`at` of the last item when more remain, else None. v1 wrote a note_added
event next to every note; the note itself is the entry, so those rows are
skipped. task_completed events are skipped too: the task_done item shows
the completion.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy.orm import Session, selectinload

from app.models import ActivityLog, Lead, Note, Task
from app.schemas.common import user_brief
from app.scoping import get_or_404, scoped

if TYPE_CHECKING:
    from app.deps import Ctx

HIDDEN_EVENT_ACTIONS = ("note_added", "task_completed")
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def _actor(user) -> Optional[dict[str, Any]]:
    brief = user_brief(user)
    return brief.model_dump() if brief else None


def activity_item(note: Note) -> dict[str, Any]:
    return {
        "type": "activity",
        "at": note.occurred_at,
        "id": note.id,
        "actor": _actor(note.author),
        "kind": note.kind,
        "outcome": note.outcome,
        "content": note.content,
        "occurred_at": note.occurred_at,
        "created_at": note.created_at,
        "edited_at": note.edited_at,
    }


def event_item(row: ActivityLog) -> dict[str, Any]:
    return {
        "type": "event",
        "at": row.created_at,
        "id": row.id,
        "actor": _actor(row.actor),
        "action": row.action,
        "detail": row.detail,
        "meta": row.meta or {},
    }


def task_done_item(task: Task) -> dict[str, Any]:
    return {
        "type": "task_done",
        "at": task.done_at,
        "id": task.id,
        "actor": _actor(task.assignee),
        "title": task.title,
        "kind": task.kind,
        "due_at": task.due_at,
        "due_has_time": task.due_has_time,
    }


def _at(item: dict[str, Any]) -> datetime:
    at = item["at"]
    if at is None:
        return _EPOCH
    return at.replace(tzinfo=UTC) if at.tzinfo is None else at


def get_timeline(
    db: Session, ctx: "Ctx", lead_id: object, before: Optional[datetime] = None, limit: int = 50
) -> tuple[list[dict[str, Any]], Optional[datetime]]:
    lead = get_or_404(db, Lead, lead_id, ctx, "lead_not_found")
    if before is not None and before.tzinfo is None:
        before = before.replace(tzinfo=UTC)

    notes = (
        scoped(db, Note, ctx)
        .where(Note.lead_id == str(lead.id), Note.deleted_at.is_(None))
        .options(selectinload(Note.author))
        .order_by(Note.occurred_at.desc(), Note.id.desc())
        .limit(limit + 1)
    )
    events = (
        scoped(db, ActivityLog, ctx)
        .where(ActivityLog.lead_id == str(lead.id), ActivityLog.action.not_in(HIDDEN_EVENT_ACTIONS))
        .options(selectinload(ActivityLog.actor))
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .limit(limit + 1)
    )
    tasks = (
        scoped(db, Task, ctx)
        .where(Task.lead_id == str(lead.id), Task.done_at.is_not(None))
        .options(selectinload(Task.assignee))
        .order_by(Task.done_at.desc(), Task.id.desc())
        .limit(limit + 1)
    )
    if before is not None:
        notes = notes.where(Note.occurred_at < before)
        events = events.where(ActivityLog.created_at < before)
        tasks = tasks.where(Task.done_at < before)

    items = (
        [activity_item(n) for n in db.scalars(notes)]
        + [event_item(e) for e in db.scalars(events)]
        + [task_done_item(t) for t in db.scalars(tasks)]
    )
    items.sort(key=_at, reverse=True)
    more = len(items) > limit
    items = items[:limit]
    return items, (_at(items[-1]) if more and items else None)
