"""schemas/tags.py: tags and saved views (spec §4.2 tags, views; §3.2 0008)."""

import json
from datetime import datetime
from typing import Annotated, Any, Dict, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.models import TAG_COLORS

TagName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
TagColor = Literal[TAG_COLORS]  # type: ignore[valid-type]
ViewName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]

MAX_VIEW_QUERY_CHARS = 2000  # a saved Leads query string, as JSON


class TagCreate(BaseModel):
    name: TagName
    color: TagColor = "stone"


class TagUpdate(BaseModel):
    name: Optional[TagName] = None
    color: Optional[TagColor] = None


class TagOut(BaseModel):
    id: UUID
    name: str
    color: str
    lead_count: int = 0


def _check_query(value: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if value is not None and len(json.dumps(value)) > MAX_VIEW_QUERY_CHARS:
        raise ValueError(f"Keep a saved view under {MAX_VIEW_QUERY_CHARS} characters.")
    return value


class ViewCreate(BaseModel):
    name: ViewName
    query: Dict[str, Any] = Field(default_factory=dict)
    shared: bool = False
    position: int = Field(0, ge=0, le=10_000)

    @field_validator("query")
    @classmethod
    def _query_size(cls, value: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return _check_query(value)


class ViewUpdate(BaseModel):
    name: Optional[ViewName] = None
    query: Optional[Dict[str, Any]] = None
    shared: Optional[bool] = None
    position: Optional[int] = Field(None, ge=0, le=10_000)

    @field_validator("query")
    @classmethod
    def _query_size(cls, value: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return _check_query(value)


class ViewOut(BaseModel):
    id: UUID
    name: str
    query: Dict[str, Any]
    shared: bool
    position: int
    owner_id: UUID
    is_mine: bool
    can_edit: bool
    created_at: Optional[datetime] = None
