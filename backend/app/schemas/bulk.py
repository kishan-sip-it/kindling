"""schemas/bulk.py: bulk actions and CSV import (spec §4.2 Leads bulk/import)."""

from typing import Annotated, Any, Dict, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, field_validator
from pydantic_core import PydanticCustomError

from app.models import LeadStatus
from app.schemas.leads import LostReason

MAX_BULK_IDS = 200
MAX_IMPORT_ROWS = 250
# Targets a CSV column can map to (the wizard's Map step).
IMPORT_FIELDS = ["name", "email", "phone", "company", "company_size", "value_amount", "source", "message",
                 "tags", "owner_email"]

BulkAction = Literal["assign", "status", "tag_add", "tag_remove", "archive", "restore"]


class BulkRequest(BaseModel):
    """`restore` (Undo) takes its leads from payload.items; `ids` is ignored."""
    ids: List[UUID] = Field(default_factory=list, max_length=MAX_BULK_IDS)
    action: BulkAction
    payload: Dict[str, Any] = Field(default_factory=dict)


class PreviousState(BaseModel):
    """A lead's owner and stage before a bulk change (what Undo puts back)."""
    id: UUID
    assignee_id: Optional[UUID] = None
    status: LeadStatus
    lost_reason: Optional[str] = Field(None, max_length=120)


# Payload of each action, validated by services/bulk.py.
class AssignPayload(BaseModel):
    assignee_id: Optional[UUID]  # required; null unassigns


class StatusPayload(BaseModel):
    status: LeadStatus
    lost_reason: Optional[LostReason] = None


class TagPayload(BaseModel):
    tag_id: UUID


class RestorePayload(BaseModel):
    items: List[PreviousState] = Field(max_length=MAX_BULK_IDS)


class Skipped(BaseModel):
    id: UUID
    reason: str  # not_found | unchanged | admin_only | not_owner | claim_first


class BulkOut(BaseModel):
    updated: int
    skipped: List[Skipped]
    previous: List[PreviousState]


Cell = Annotated[str, StringConstraints(max_length=10_000)]
ColumnName = Annotated[str, StringConstraints(max_length=200)]


class ImportRequest(BaseModel):
    """One batch of the import wizard. `mapping` is {CSV column: target field};
    an empty target skips the column."""
    rows: List[Dict[ColumnName, Optional[Cell]]]
    mapping: Dict[ColumnName, str] = Field(max_length=100)
    on_duplicate: Literal["skip", "update"] = "skip"
    dry_run: bool = False

    @field_validator("rows", mode="before")
    @classmethod
    def _row_limit(cls, value: Any) -> Any:
        if isinstance(value, list) and len(value) > MAX_IMPORT_ROWS:
            raise PydanticCustomError("too_many_rows", "Send at most 250 rows per batch.")
        return value

    @field_validator("mapping")
    @classmethod
    def _targets(cls, value: Dict[str, str]) -> Dict[str, str]:
        used = [target for target in value.values() if target]
        unknown = [target for target in used if target not in IMPORT_FIELDS]
        if unknown:
            raise PydanticCustomError("invalid_mapping", "Map each column to a lead field or skip it.")
        if len(used) != len(set(used)):
            raise PydanticCustomError("invalid_mapping", "Map each lead field from one column only.")
        return {column: target for column, target in value.items() if target}


class ImportResult(BaseModel):
    row: int  # 0-based index into the batch's rows
    status: Literal["created", "updated", "duplicate", "error"]
    errors: List[str] = []
    lead_id: Optional[UUID] = None  # the new, updated or matching lead


class TagRef(BaseModel):
    id: UUID
    name: str


class ImportOut(BaseModel):
    results: List[ImportResult]
    tag: Optional[TagRef] = None
