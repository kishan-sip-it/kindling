"""schemas/tasks.py: follow-up tasks (spec §4.2 Tasks).

due_at in: a date ("2026-03-10") for a date-only task, or a datetime with
due_has_time true. The service stores a date-only task as 23:59:59 in the
assignee's timezone. due_at out: always a UTC datetime, plus `bucket` in the
caller's timezone (overdue | today | week | later | none | done).
"""

from datetime import date, datetime
from typing import Annotated, Any, List, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.models import TASK_KINDS
from app.schemas.activities import ActivityCreate
from app.schemas.common import UserBrief, user_brief
from app.timeutil import Bucket, due_bucket

TaskKind = Literal[TASK_KINDS]  # type: ignore[valid-type]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
# datetime first: smart-mode Union would read "...T00:00:00Z" as a bare date
# and drop the instant. "2026-03-10" still parses (as naive midnight).
DueIn = Union[datetime, date]
OwnerParam = Annotated[str, Field(pattern=r"^(me|all|[0-9a-fA-F-]{36})$")]
DueParam = Literal["overdue", "today", "week", "later", "none", "done"]


class TaskCreate(BaseModel):
    title: Title
    kind: TaskKind = "todo"
    due_at: Optional[DueIn] = None
    due_has_time: bool = False
    assignee_id: Optional[UUID] = None  # default: the caller
    lead_id: Optional[UUID] = None


class TaskUpdate(BaseModel):
    """PATCH /api/tasks/{id}: only the fields sent are changed. due_at null clears the date."""
    title: Optional[Title] = None
    kind: Optional[TaskKind] = None
    due_at: Optional[DueIn] = None
    due_has_time: Optional[bool] = None
    assignee_id: Optional[UUID] = None

    @field_validator("title", "kind", "due_has_time", "assignee_id", mode="before")
    @classmethod
    def _required_if_sent(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("This field can't be empty.")
        return value


class TaskComplete(BaseModel):
    """Optionally log what happened on the task's lead in the same step."""
    log: Optional[ActivityCreate] = None


class TaskSnooze(BaseModel):
    preset: Literal["1d", "3d", "next_monday"]


class TaskLead(BaseModel):
    id: UUID
    name: str
    company: Optional[str] = None
    status: str


class TaskOut(BaseModel):
    id: UUID
    title: str
    kind: str
    due_at: Optional[datetime] = None
    due_has_time: bool
    done_at: Optional[datetime] = None
    bucket: Bucket
    assignee: Optional[UserBrief] = None
    created_by_id: UUID
    lead_id: Optional[UUID] = None
    lead: Optional[TaskLead] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class TaskListOut(BaseModel):
    items: List[TaskOut]
    total: int
    page: int
    page_size: int


def task_out(task, now: datetime, tz: str) -> TaskOut:
    """TaskOut of a Task row; `bucket` is computed in the viewer's timezone `tz`."""
    lead = task.lead
    return TaskOut(
        id=task.id,
        title=task.title,
        kind=task.kind,
        due_at=task.due_at,
        due_has_time=task.due_has_time,
        done_at=task.done_at,
        bucket=due_bucket(task.due_at, task.due_has_time, task.done_at, now, tz),
        assignee=user_brief(task.assignee),
        created_by_id=task.created_by_id,
        lead_id=task.lead_id,
        lead=TaskLead(id=lead.id, name=lead.name, company=lead.company, status=lead.status) if lead else None,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )
