"""schemas/home.py: Today, the pipeline board and notifications (spec §4.2)."""

from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import UserBrief
from app.schemas.leads import LeadOut, MoneyOut
from app.schemas.tasks import TaskOut


class TodayKpis(BaseModel):
    open_pipeline_value: MoneyOut
    new_this_week: int
    won_this_month_value: MoneyOut
    overdue_tasks: int
    currency: str


class WaitingLeadOut(LeadOut):
    """A lead waiting for its first response; the SLA clock runs from created_at."""
    sla_due_at: Optional[datetime] = None


class TodayOut(BaseModel):
    """Each list holds at most 8 items; *_total is the full count ("View all (n)")."""
    kpis: TodayKpis
    overdue: List[TaskOut]
    overdue_total: int
    due_today: List[TaskOut]
    due_today_total: int
    waiting: List[WaitingLeadOut]
    waiting_total: int
    triage: List[LeadOut]
    triage_total: int
    going_cold: List[LeadOut]
    going_cold_total: int
    no_next_step: List[LeadOut]
    no_next_step_total: int


class PipelineColumn(BaseModel):
    status: str
    count: int
    value_sum: MoneyOut
    items: List[LeadOut]


class NotificationOut(BaseModel):
    id: UUID
    kind: str
    body: str
    lead_id: Optional[UUID] = None
    task_id: Optional[UUID] = None
    actor: Optional[UserBrief] = None
    created_at: datetime
    read_at: Optional[datetime] = None


class NotificationListOut(BaseModel):
    items: List[NotificationOut]
    unread_count: int


class NotificationRead(BaseModel):
    """Mark the given ids (only the caller's own) or all of them as read."""
    ids: List[UUID] = Field(default_factory=list, max_length=200)
    all: bool = False


class UnreadCountOut(BaseModel):
    unread_count: int
