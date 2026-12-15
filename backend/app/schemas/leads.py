"""schemas/leads.py: lead requests, responses and list filters (spec §4.2 Leads).

Every string has a max_length matching its column, so an over-long value is
a 422 on its field, never a database error (spec §6.2.7).
"""

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Any, Dict, List, Literal, Optional
from uuid import UUID

from pydantic import (
    AfterValidator,
    AliasChoices,
    BaseModel,
    Field,
    PlainSerializer,
    StringConstraints,
    field_validator,
)
from pydantic_core import PydanticCustomError

from app.models import LEAD_SOURCES, LeadStatus
from app.schemas.common import Email, UserBrief, user_brief

MAX_VALUE = Decimal("9999999999.99")
CENT = Decimal("0.01")


def _check_value(value: Decimal) -> Decimal:
    if not Decimal(0) <= value <= MAX_VALUE:
        raise PydanticCustomError("value_out_of_range", "Use an amount from 0 to 9,99,99,99,999.99.")
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


# Deal value in: 0 to 9,999,999,999.99 (numeric(12,2)), rounded to paise/cents.
Money = Annotated[Decimal, AfterValidator(_check_value)]
# Deal value out: a JSON number, so the UI formats it directly (₹2,40,000).
MoneyOut = Annotated[
    Optional[Decimal],
    PlainSerializer(lambda v: float(v) if v is not None else None, return_type=Optional[float]),
]

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)]
Company = Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)]
CompanySize = Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)]
Message = Annotated[str, StringConstraints(max_length=5000)]
LostReason = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
Source = Literal[LEAD_SOURCES]  # type: ignore[valid-type]

SortKey = Literal["created_at", "-created_at", "value", "-value", "last_activity_at", "-last_activity_at",
                  "next_due", "name"]
View = Literal["waiting", "stale", "no_next_step", "won_this_month"]

# Fields a PATCH may change; currency follows the workspace (spec §3.2 0005).
EDITABLE_FIELDS = ("name", "email", "phone", "company", "company_size", "value_amount",
                   "expected_close_date", "source", "message")


Utm = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Referrer = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
LandingPath = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]

_PUBLIC_OPTIONAL = ("phone", "company", "company_size", "message", "utm_source", "utm_medium",
                    "utm_campaign", "referrer", "landing_path")


class PublicLeadIn(BaseModel):
    """What the public, unauthenticated capture form submits (spec §4.2 Public).

    `website` is the honeypot (people leave it empty) and `t` the
    issued_at_token from GET /api/public/forms/{key}. The legacy v1 endpoint
    sends neither."""
    name: Name
    email: Email
    phone: Optional[Phone] = None
    company: Optional[Company] = None
    company_size: Optional[CompanySize] = None
    message: Optional[Message] = None
    utm_source: Optional[Utm] = None
    utm_medium: Optional[Utm] = None
    utm_campaign: Optional[Utm] = None
    referrer: Optional[Referrer] = None
    landing_path: Optional[LandingPath] = None
    website: Optional[str] = Field(None, max_length=500)
    t: Optional[str] = Field(None, max_length=64)

    @field_validator(*_PUBLIC_OPTIONAL, mode="after")
    @classmethod
    def _blank_is_none(cls, value: Optional[str]) -> Optional[str]:
        return value if value and value.strip() else None


# v1 name, kept for imports that still use it.
PublicLeadCreate = PublicLeadIn


class LeadCreate(BaseModel):
    name: Name
    email: Email
    phone: Optional[Phone] = None
    company: Optional[Company] = None
    company_size: Optional[CompanySize] = None
    message: Optional[Message] = None
    source: Source = "manual"
    value_amount: Optional[Money] = None
    expected_close_date: Optional[date] = None
    # Admins may pick an owner; a member always becomes the owner.
    assignee_id: Optional[UUID] = None


class LeadUpdate(BaseModel):
    """PATCH /api/leads/{id}: only the fields sent are changed."""
    name: Optional[Name] = None
    email: Optional[Email] = None
    phone: Optional[Phone] = None
    company: Optional[Company] = None
    company_size: Optional[CompanySize] = None
    message: Optional[Message] = None
    source: Optional[Source] = None
    value_amount: Optional[Money] = None
    expected_close_date: Optional[date] = None

    @field_validator("name", "email", "source", mode="before")
    @classmethod
    def _required_if_sent(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("This field can't be empty.")
        return value


class LeadStatusUpdate(BaseModel):
    status: LeadStatus
    lost_reason: Optional[LostReason] = None


class LeadAssignUpdate(BaseModel):
    # null = unassign. v1 clients send assigned_to_id.
    assignee_id: Optional[UUID] = Field(None, validation_alias=AliasChoices("assignee_id", "assigned_to_id"))


class LeadFilters(BaseModel):
    """Every GET /api/leads query parameter (spec §4.2). `search` is the v1
    name of `q`; `assigned_to_id` the v1 form of `owner=<id>`."""
    status: List[LeadStatus] = []
    owner: Optional[str] = Field(None, max_length=36)
    assigned_to_id: Optional[UUID] = None
    tag: List[UUID] = []  # any of these tags
    source: Optional[str] = Field(None, max_length=100)
    q: Optional[str] = Field(None, max_length=200)
    search: Optional[str] = Field(None, max_length=200)
    value_min: Optional[Decimal] = Field(None, ge=0)
    value_max: Optional[Decimal] = Field(None, ge=0)
    created_from: Optional[date] = None
    created_to: Optional[date] = None
    close_before: Optional[date] = None
    # Report drill-downs (spec §7.9): when the lead entered its current stage
    # (closed in range for won/lost), days in the current stage, lost reason.
    stage_changed_from: Optional[date] = None
    stage_changed_to: Optional[date] = None
    stage_age_min: Optional[int] = Field(None, ge=0, le=36500)
    stage_age_max: Optional[int] = Field(None, ge=0, le=36500)
    lost_reason: Optional[str] = Field(None, max_length=120)
    view: Optional[View] = None
    archived: Literal["0", "1", "only"] = "0"
    sort: SortKey = "-created_at"

    @field_validator("owner")
    @classmethod
    def _owner(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value in ("me", "none"):
            return value
        try:
            return str(UUID(value))
        except ValueError:
            raise ValueError("Use me, none or a person's id.") from None

    @property
    def text(self) -> str:
        return (self.q or self.search or "").strip()


class TagBrief(BaseModel):
    id: UUID
    name: str
    color: str


def tag_brief(tag) -> TagBrief:
    return TagBrief(id=tag.id, name=tag.name, color=tag.color)


class TaskBrief(BaseModel):
    id: UUID
    title: str
    kind: str
    due_at: Optional[datetime] = None
    due_has_time: bool = False


class LeadOut(BaseModel):
    id: UUID
    name: str
    email: str  # v1 rows were never validated strictly; output is not re-validated
    phone: Optional[str] = None
    company: Optional[str] = None
    company_size: Optional[str] = None
    message: Optional[str] = None
    source: Optional[str] = None
    status: str
    assigned_to_id: Optional[UUID] = None
    owner: Optional[UserBrief] = None
    value_amount: MoneyOut = None
    currency: Optional[str] = None
    expected_close_date: Optional[date] = None
    lost_reason: Optional[str] = None
    stage_changed_at: Optional[datetime] = None
    last_activity_at: Optional[datetime] = None
    first_response_at: Optional[datetime] = None
    utm_source: Optional[str] = None
    utm_medium: Optional[str] = None
    utm_campaign: Optional[str] = None
    referrer: Optional[str] = None
    landing_path: Optional[str] = None
    archived_at: Optional[datetime] = None
    created_by_id: Optional[UUID] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    tags: List[TagBrief] = []  # sorted by name
    next_task: Optional[TaskBrief] = None  # the earliest open task (no due date sorts last)


class LeadStatusOut(LeadOut):
    open_task_count: int = 0


class LeadDetailOut(LeadOut):
    created_by: Optional[UserBrief] = None
    open_tasks: List[TaskBrief] = []  # earliest first


class LeadCounts(BaseModel):
    mine: int
    unassigned: int
    open: int
    waiting: int
    stale: int
    no_next_step: int
    won_this_month: int
    archived: int


class LeadListOut(BaseModel):
    items: List[LeadOut]
    total: int
    page: int
    page_size: int
    counts: LeadCounts


class DuplicateOut(BaseModel):
    id: UUID
    name: str
    company: Optional[str] = None
    status: str


class LeadCreated(BaseModel):
    lead: LeadOut
    duplicates: List[DuplicateOut]


class RelatedOut(DuplicateOut):
    reason: Literal["duplicate", "same_company", "same_domain"]


_LEAD_COLUMNS = tuple(
    name for name in LeadOut.model_fields
    if name not in {"owner", "tags", "next_task"}
)


def task_brief(task) -> Optional[TaskBrief]:
    if task is None:
        return None
    return TaskBrief(id=task.id, title=task.title, kind=task.kind, due_at=task.due_at,
                     due_has_time=task.due_has_time)


def lead_fields(lead, next_task=None) -> Dict[str, Any]:
    """LeadOut fields of a Lead row (owner from the loaded assigned_to;
    next_task is the Task row the caller looked up, see lead_service.next_tasks)."""
    data = {name: getattr(lead, name) for name in _LEAD_COLUMNS}
    data["owner"] = user_brief(lead.assigned_to)
    data["tags"] = [tag_brief(t) for t in lead.tags]
    data["next_task"] = task_brief(next_task)
    return data


def lead_out(lead, next_task=None) -> LeadOut:
    return LeadOut(**lead_fields(lead, next_task))


def duplicate_out(lead) -> DuplicateOut:
    return DuplicateOut(id=lead.id, name=lead.name, company=lead.company, status=lead.status)
