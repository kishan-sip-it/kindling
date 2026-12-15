"""services/task_service.py: follow-up tasks (spec §4.2 Tasks, §5 Tasks).

Rules:
- Admins create tasks for anyone; members only for themselves. Admins edit
  any task; members the ones assigned to them or ones they created
  (policies.can_edit_task). A member cannot hand a task to someone else.
- The assignee is an active person in the workspace (else 422
  invalid_assignee); a linked lead must be in the workspace (else 404).
- A date-only task is due at 23:59:59 in the assignee's timezone. Buckets
  (overdue, today, …) are computed in the viewer's timezone.
- Completing a task linked to a lead writes a `task_completed` event; with
  `log` it also writes the activity, all in one commit. A completed task
  shows on the lead's timeline as a `task_done` item.

The clock is timeutil.utcnow(), so tests can freeze it.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import TYPE_CHECKING, Any, Optional, Union

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app import policies, timeutil
from app.errors import AppError
from app.models import Lead, Task, User
from app.schemas.activities import ActivityCreate
from app.schemas.tasks import DUE_PRESET_DAYS, TaskCreate, TaskUpdate
from app.scoping import get_or_404, scoped
from app.services.activity_service import build_activity, log_activity

if TYPE_CHECKING:
    from app.deps import Ctx

DONE_WINDOW = timedelta(days=7)  # "Done (last 7 days)"

DueValue = Union[date, datetime, None]


def _not_allowed(message: str) -> AppError:
    return AppError(403, "not_allowed", message)


def _active_assignee(db: Session, ctx: "Ctx", user_id: object) -> User:
    target = db.scalars(scoped(db, User, ctx).where(User.id == str(user_id))).one_or_none()
    if target is None or not target.is_active:
        raise AppError(422, "invalid_assignee", "Choose an active person in this workspace.", "assignee_id")
    return target


def _check_assignee(db: Session, ctx: "Ctx", assignee_id: object) -> User:
    if not policies.can_create_task_for(ctx.user, assignee_id):
        raise _not_allowed("You can add tasks for yourself. Only an admin can give a task to someone else.")
    return _active_assignee(db, ctx, assignee_id)


def normalize_due(value: DueValue, has_time: bool, tz: str) -> tuple[Optional[datetime], bool]:
    """(due_at in UTC, due_has_time) from client input.

    Date-only: 23:59:59 on that day in `tz` (the assignee's timezone). A
    datetime sent for a date-only task counts by its local date in `tz`
    (so a due_at the API returned round-trips unchanged; a naive one by its
    own date). Timed: a naive datetime is local time in `tz`; a bare date
    means 00:00 local."""
    if value is None:
        return None, False
    zone = timeutil.zone(tz)
    if has_time:
        if isinstance(value, datetime):
            dt = value if value.tzinfo is not None else value.replace(tzinfo=zone)
        else:
            dt = datetime.combine(value, time.min, tzinfo=zone)
        return dt.astimezone(UTC), True
    if isinstance(value, datetime):
        day = value.date() if value.tzinfo is None else value.astimezone(zone).date()
    else:
        day = value
    return timeutil.end_of_local_day(day, tz), False


def _task_query(db: Session, ctx: "Ctx"):
    return scoped(db, Task, ctx).options(selectinload(Task.assignee), selectinload(Task.lead))


def get_task(db: Session, ctx: "Ctx", task_id: object) -> Task:
    return get_or_404(db, Task, task_id, ctx, "task_not_found")


def _editable(db: Session, ctx: "Ctx", task_id: object) -> Task:
    task = get_task(db, ctx, task_id)
    if not policies.can_edit_task(ctx.user, task):
        raise _not_allowed("Only the person this task is for, whoever created it, or an admin can change it.")
    return task


def _saved(db: Session, task: Task) -> Task:
    db.commit()
    db.refresh(task)
    return task


def build_task(
    db: Session,
    ctx: "Ctx",
    *,
    assignee: User,
    lead: Optional[Lead],
    title: str,
    kind: str,
    due_at: DueValue,
    due_has_time: bool,
) -> Task:
    """Add a task (no commit). Also used for the "Set next step" of a logged activity."""
    due, has_time = normalize_due(due_at, due_has_time, assignee.timezone)
    now = timeutil.utcnow()
    task = Task(
        workspace_id=ctx.workspace_id,
        lead_id=lead.id if lead is not None else None,
        assignee_id=assignee.id,
        created_by_id=ctx.user.id,
        title=title,
        kind=kind,
        due_at=due,
        due_has_time=has_time,
        created_at=now,
        updated_at=now,
    )
    db.add(task)
    return task


def create(db: Session, ctx: "Ctx", data: TaskCreate) -> Task:
    assignee = _check_assignee(db, ctx, data.assignee_id or ctx.user.id)
    lead = get_or_404(db, Lead, data.lead_id, ctx, "lead_not_found") if data.lead_id else None
    due_at: DueValue = data.due_at
    has_time = data.due_has_time
    if data.due_preset is not None:
        # "tomorrow" is the assignee's tomorrow: count days from today in their zone.
        today = timeutil.local_date(timeutil.utcnow(), assignee.timezone)
        due_at, has_time = today + timedelta(days=DUE_PRESET_DAYS[data.due_preset]), False
    task = build_task(db, ctx, assignee=assignee, lead=lead, title=data.title, kind=data.kind,
                      due_at=due_at, due_has_time=has_time)
    return _saved(db, task)


def update(db: Session, ctx: "Ctx", task_id: object, data: TaskUpdate) -> Task:
    task = _editable(db, ctx, task_id)
    sent = data.model_fields_set
    old_tz = task.assignee.timezone
    tz = old_tz
    if "assignee_id" in sent and str(data.assignee_id) != str(task.assignee_id):
        assignee = _check_assignee(db, ctx, data.assignee_id)
        task.assignee_id = assignee.id
        task.assignee = assignee
        tz = assignee.timezone
    if "title" in sent:
        task.title = data.title
    if "kind" in sent:
        task.kind = data.kind

    if "due_at" in sent or "due_has_time" in sent:
        has_time = data.due_has_time if "due_has_time" in sent else task.due_has_time
        if "due_at" in sent:
            value: DueValue = data.due_at
        elif task.due_at is not None and not task.due_has_time:
            value = timeutil.local_date(task.due_at, old_tz)
        else:
            value = task.due_at
        task.due_at, task.due_has_time = normalize_due(value, has_time, tz)
    elif tz != old_tz and task.due_at is not None and not task.due_has_time:
        # A date-only task keeps its day, now ending in the new assignee's timezone.
        task.due_at = timeutil.end_of_local_day(timeutil.local_date(task.due_at, old_tz), tz)
    task.updated_at = timeutil.utcnow()
    return _saved(db, task)


def complete(db: Session, ctx: "Ctx", task_id: object, log: Optional[ActivityCreate] = None) -> Task:
    task = _editable(db, ctx, task_id)
    if task.done_at is not None:
        return task
    if log is not None and task.lead_id is None:
        raise AppError(422, "validation_error", "This task has no lead to log on.", "log")
    now = timeutil.utcnow()
    lead = get_or_404(db, Lead, task.lead_id, ctx, "lead_not_found") if task.lead_id else None
    if lead is not None:
        if log is not None:
            build_activity(db, ctx, lead, log, now)  # checks the caller may log on the lead
        log_activity(db, lead=lead, action="task_completed", actor_id=ctx.user.id, detail=task.title,
                     meta={"task_id": str(task.id), "title": task.title, "kind": task.kind})
    task.done_at = now
    task.updated_at = now
    return _saved(db, task)


def reopen(db: Session, ctx: "Ctx", task_id: object) -> Task:
    task = _editable(db, ctx, task_id)
    if task.done_at is None:
        return task
    task.done_at = None
    task.updated_at = timeutil.utcnow()
    return _saved(db, task)


def snooze(db: Session, ctx: "Ctx", task_id: object, preset: str) -> Task:
    """Move the due date by a preset, in the assignee's timezone; the time of day stays."""
    task = _editable(db, ctx, task_id)
    now = timeutil.utcnow()
    task.due_at = timeutil.snooze_target(preset, task.due_at, now, task.assignee.timezone)  # type: ignore[arg-type]
    task.updated_at = now
    return _saved(db, task)


def delete(db: Session, ctx: "Ctx", task_id: object) -> None:
    task = _editable(db, ctx, task_id)
    db.delete(task)
    db.commit()


def due_clause(due: str, now: datetime, tz: str) -> Any:
    """SQL condition for one bucket, matching timeutil.due_bucket."""
    end_today, end_week = timeutil.bucket_bounds(now, tz)
    is_open = Task.done_at.is_(None)
    clauses = {
        "overdue": is_open & (Task.due_at < now),
        "today": is_open & (Task.due_at >= now) & (Task.due_at <= end_today),
        "week": is_open & (Task.due_at > end_today) & (Task.due_at <= end_week),
        "later": is_open & (Task.due_at > end_week),
        "none": is_open & Task.due_at.is_(None),
        "done": Task.done_at >= now - DONE_WINDOW,
    }
    return clauses[due]


def list_tasks(
    db: Session,
    ctx: "Ctx",
    owner: str = "me",
    due: Optional[str] = None,
    lead_id: Optional[object] = None,
    page: int = 1,
    page_size: int = 100,
) -> tuple[list[Task], int]:
    """Tasks for owner me | all | <user id>. Without `due`: open tasks plus
    the ones done in the last 7 days (the Tasks page groups them). Open
    tasks first by due date (undated last); done ones newest first."""
    now = timeutil.utcnow()
    query = _task_query(db, ctx)
    if owner == "me":
        query = query.where(Task.assignee_id == ctx.user.id)
    elif owner != "all":
        query = query.where(Task.assignee_id == str(owner))
    if lead_id is not None:
        query = query.where(Task.lead_id == str(lead_id))
    if due:
        query = query.where(due_clause(due, now, ctx.user.timezone))
    else:
        query = query.where(or_(Task.done_at.is_(None), Task.done_at >= now - DONE_WINDOW))

    total = db.scalar(select(func.count()).select_from(query.subquery()))
    is_done = case((Task.done_at.is_(None), 0), else_=1)
    open_due = case((Task.done_at.is_(None), Task.due_at))
    items = db.scalars(
        query.order_by(is_done, open_due.asc().nulls_last(), Task.done_at.desc(), Task.created_at, Task.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return list(items), int(total or 0)
