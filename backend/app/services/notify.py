"""services/notify.py: in-app notifications (spec §4.2 notifications, §3.2 0007).

Kinds:
  assigned                someone else gave you a lead
  stage_changed_by_other  someone else moved a lead you own
  new_web_lead            a lead came in through the public form (admins; K8)
  task_overdue            one of your tasks passed its due time

There is no cron: reading the list creates the missing task_overdue rows
for the caller (ensure_overdue). notify() never notifies people about their
own actions, and never commits: the change it reports commits it.

Importing this module registers the lead hooks (lead_service.on_assigned,
lead_service.on_status_changed, lead_service.on_public_lead); app.main imports it through the
notifications router.
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any, Iterable, Optional

from sqlalchemy import and_, delete, exists, func, select, update
from sqlalchemy.orm import Session, selectinload

from app.models import Lead, Notification, Task, User, UserRole, Workspace
from app.scoping import scoped
from app.services import lead_service

if TYPE_CHECKING:
    from app.deps import Ctx

BODY_MAX = 300
LIST_LIMIT = 50
OVERDUE_BATCH = 50


def notify(
    db: Session,
    *,
    workspace_id: object,
    user_id: object,
    kind: str,
    body: str,
    lead_id: object = None,
    task_id: object = None,
    actor_id: object = None,
    now: Optional[datetime] = None,
) -> None:
    if user_id is None or (actor_id is not None and str(user_id) == str(actor_id)):
        return
    row = Notification(
        workspace_id=workspace_id,
        user_id=user_id,
        kind=kind,
        body=body[:BODY_MAX],
        lead_id=lead_id,
        task_id=task_id,
        actor_id=actor_id,
    )
    if now is not None:
        row.created_at = now
    db.add(row)


# --- lead hooks ------------------------------------------------------------------

def on_lead_assigned(db: Session, ctx: "Ctx", lead: Lead, old_assignee_id: object) -> None:
    if lead.assigned_to_id is None:
        return
    notify(db, workspace_id=lead.workspace_id, user_id=lead.assigned_to_id, kind="assigned",
           body=f"{ctx.user.full_name} assigned {lead.name} to you.", lead_id=lead.id, actor_id=ctx.user.id)


def on_lead_status_changed(db: Session, ctx: "Ctx", lead: Lead, old_status: str) -> None:
    # Stage names are labelled in the UI (themed or plain), so the body names no stage.
    if lead.assigned_to_id is None:
        return
    notify(db, workspace_id=lead.workspace_id, user_id=lead.assigned_to_id, kind="stage_changed_by_other",
           body=f"{ctx.user.full_name} changed the stage of {lead.name}.", lead_id=lead.id, actor_id=ctx.user.id)


def on_public_lead(db: Session, ws: Workspace, lead: Lead) -> None:
    """new_web_lead for every active admin of the lead's workspace."""
    # No ctx here (the public form has no session): the admins of the one
    # workspace the form key resolved to.
    admins = db.scalars(
        select(User.id).where(User.workspace_id == ws.id, User.role == UserRole.admin.value,
                              User.is_active.is_(True))
    ).all()
    company = f" ({lead.company})" if lead.company else ""
    for admin_id in admins:
        notify(db, workspace_id=ws.id, user_id=admin_id, kind="new_web_lead",
               body=f"New lead from the website: {lead.name}{company}.", lead_id=lead.id)


def register_hooks() -> None:
    """Idempotent: each hook is added once."""
    for hooks, fn in ((lead_service.on_assigned, on_lead_assigned),
                      (lead_service.on_status_changed, on_lead_status_changed),
                      (lead_service.on_public_lead, on_public_lead)):
        if fn not in hooks:
            hooks.append(fn)


register_hooks()


# --- overdue tasks and the list ----------------------------------------------------

def ensure_overdue(db: Session, ctx: "Ctx", now: datetime) -> int:
    """Create a task_overdue notification for each of the caller's open
    overdue tasks that has none since it became due (a task snoozed and
    overdue again gets a new one). Returns how many were added (no commit)."""
    already = exists().where(
        Notification.task_id == Task.id,
        Notification.user_id == ctx.user.id,
        Notification.kind == "task_overdue",
        Notification.created_at >= Task.due_at,
    )
    tasks = db.scalars(
        scoped(db, Task, ctx)
        .where(Task.assignee_id == ctx.user.id, Task.done_at.is_(None), Task.due_at < now, ~already)
        .order_by(Task.due_at)
        .limit(OVERDUE_BATCH)
    ).all()
    for task in tasks:
        notify(db, workspace_id=task.workspace_id, user_id=ctx.user.id, kind="task_overdue",
               body=f"Overdue: {task.title}", lead_id=task.lead_id, task_id=task.id, now=now)
    return len(tasks)


def _mine(db: Session, ctx: "Ctx"):
    return scoped(db, Notification, ctx).where(Notification.user_id == ctx.user.id)


def unread_count(db: Session, ctx: "Ctx") -> int:
    query = _mine(db, ctx).where(Notification.read_at.is_(None))
    return int(db.scalar(select(func.count()).select_from(query.subquery())) or 0)


def list_notifications(
    db: Session, ctx: "Ctx", now: datetime, unread_only: bool = False
) -> tuple[list[Notification], int]:
    """The caller's newest notifications (at most 50) and their unread count."""
    if ensure_overdue(db, ctx, now):
        db.commit()
    query = _mine(db, ctx).options(selectinload(Notification.actor))
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    items = db.scalars(
        query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(LIST_LIMIT)
    ).all()
    return list(items), unread_count(db, ctx)


def mark_read(db: Session, ctx: "Ctx", now: datetime, ids: Iterable[Any] = (), all: bool = False) -> int:
    """Mark the caller's own notifications read (ids of others are ignored). Returns the unread count."""
    ids = [str(i) for i in ids]
    if all or ids:
        where = [Notification.workspace_id == ctx.workspace_id, Notification.user_id == ctx.user.id,
                 Notification.read_at.is_(None)]
        if not all:
            where.append(Notification.id.in_(ids))
        db.execute(update(Notification).where(and_(*where)).values(read_at=now).execution_options(
            synchronize_session=False))
        db.commit()
    return unread_count(db, ctx)


def prune_old(db: Session, before: datetime) -> int:
    """Delete notifications created before `before`, in every workspace
    (daily cron, spec §4.2). Never commits."""
    # Unscoped on purpose: housekeeping across all workspaces, no session.
    result = db.execute(delete(Notification).where(Notification.created_at < before))
    return int(result.rowcount or 0)
