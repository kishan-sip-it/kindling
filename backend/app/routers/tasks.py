"""routers/tasks.py: follow-up tasks (spec §4.2 Tasks). Rules and queries
live in services/task_service.py; buckets use the caller's timezone."""

from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import TaskComplete, TaskCreate, TaskListOut, TaskOut, TaskSnooze, TaskUpdate, task_out
from app.schemas.tasks import DueParam, OwnerParam
from app.services import calendar_service, task_service

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def _out(task, ctx: Ctx) -> TaskOut:
    return task_out(task, timeutil.utcnow(), ctx.user.timezone)


@router.get("", response_model=TaskListOut)
def list_tasks(
    owner: OwnerParam = "me",
    due: Optional[DueParam] = None,
    lead_id: Optional[UUID] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=100),
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    items, total = task_service.list_tasks(db, ctx, owner, due, lead_id, page, page_size)
    now = timeutil.utcnow()
    return TaskListOut(items=[task_out(t, now, ctx.user.timezone) for t in items],
                       total=total, page=page, page_size=page_size)


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _out(task_service.create(db, ctx, payload), ctx)


@router.get("/{task_id}.ics")
def task_ics(task_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """One task as an .ics file ("Add to calendar")."""
    body = calendar_service.task_ics(db, ctx, task_id, timeutil.utcnow())
    return Response(body, media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="kindling-task.ics"'})


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(task_id: UUID, payload: TaskUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _out(task_service.update(db, ctx, task_id, payload), ctx)


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(
    task_id: UUID, payload: Optional[TaskComplete] = None, db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    return _out(task_service.complete(db, ctx, task_id, payload.log if payload else None), ctx)


@router.post("/{task_id}/reopen", response_model=TaskOut)
def reopen_task(task_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _out(task_service.reopen(db, ctx, task_id), ctx)


@router.post("/{task_id}/snooze", response_model=TaskOut)
def snooze_task(task_id: UUID, payload: TaskSnooze, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _out(task_service.snooze(db, ctx, task_id, payload.preset), ctx)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    task_service.delete(db, ctx, task_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
