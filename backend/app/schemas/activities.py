"""schemas/activities.py: timeline entries and activity requests (spec §4.2 Timeline and activities)."""

from datetime import date, datetime
from typing import Annotated, Any, Dict, List, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.models import ACTIVITY_KINDS, ACTIVITY_OUTCOMES, TASK_KINDS

Kind = Literal[ACTIVITY_KINDS]  # type: ignore[valid-type]
Outcome = Literal[ACTIVITY_OUTCOMES]  # type: ignore[valid-type]
Content = Annotated[str, StringConstraints(max_length=10000)]


class NextTaskIn(BaseModel):
    """"Set next step" while logging: a task on the same lead for its owner."""
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    kind: Literal[TASK_KINDS] = "todo"  # type: ignore[valid-type]
    due_at: Optional[Union[datetime, date]] = None  # datetime first, see schemas/tasks.py
    due_has_time: bool = False


class ActivityCreate(BaseModel):
    """A note needs text; a call, email, meeting or WhatsApp needs text or an outcome."""
    kind: Kind
    content: Content = ""
    outcome: Optional[Outcome] = None
    occurred_at: Optional[datetime] = None  # defaults to now
    next_task: Optional[NextTaskIn] = None

    @model_validator(mode="after")
    def _something_happened(self) -> "ActivityCreate":
        if not self.content.strip() and (self.kind == "note" or self.outcome is None):
            raise ValueError("Write what happened" + (" or pick an outcome." if self.kind != "note" else "."))
        return self


class ActivityUpdate(BaseModel):
    """PATCH /api/activities/{id}: only the fields sent are changed."""
    content: Optional[Content] = None
    outcome: Optional[Outcome] = None


class NoteCreate(BaseModel):
    """v1 POST /api/leads/{id}/notes: an alias for an activity of kind note."""
    content: Content = Field(min_length=1)


class NoteOut(BaseModel):
    id: UUID
    content: str
    author_id: UUID
    author_name: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TimelineOut(BaseModel):
    """Items newest first; each is {type: "activity"|"event"|"task_done", at, id, actor, ...}."""
    items: List[Dict[str, Any]]
    next_before: Optional[datetime] = None
