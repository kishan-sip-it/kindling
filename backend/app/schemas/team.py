"""schemas/team.py: team admin, workspace settings and audit (spec §4.2 Team/workspace).

The team list itself is built as plain dicts by user_service.list_users,
because its fields depend on the caller's role.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.models import UserRole
from app.schemas.common import Email, UserBrief


class UserInvite(BaseModel):
    full_name: str = Field(min_length=1, max_length=255)
    email: Email
    role: UserRole = UserRole.member


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(None, max_length=255)
    role: Optional[UserRole] = None


class DeactivateRequest(BaseModel):
    reassign_to: Optional[UUID] = None


class TeamUserOut(BaseModel):
    """A team list row as an admin sees it."""
    id: UUID
    full_name: str
    role: UserRole
    is_active: bool
    email: str  # plain str: sandbox users have @sandbox.invalid addresses
    last_login_at: Optional[datetime] = None
    open_leads: int
    overdue_tasks: int


class InviteOut(BaseModel):
    user: TeamUserOut
    one_time_password: str


class OneTimePasswordOut(BaseModel):
    one_time_password: str


class DeactivateOut(BaseModel):
    user: TeamUserOut
    reassigned_leads: int
    reassigned_tasks: int


class WorkspaceOut(BaseModel):
    id: UUID
    name: str
    slug: str
    is_demo: bool
    expires_at: Optional[datetime] = None
    settings: Dict[str, Any]
    public_form_key: Optional[str] = None  # admins only
    created_at: Optional[datetime] = None


class WorkspaceUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=120)
    settings: Optional[Dict[str, Any]] = None


class FormKeyOut(BaseModel):
    public_form_key: str


class AuditEventOut(BaseModel):
    id: UUID
    action: str
    actor: Optional[UserBrief] = None
    target: Optional[UserBrief] = None
    meta: Dict[str, Any]
    created_at: datetime


class AuditListOut(BaseModel):
    items: List[AuditEventOut]
    total: int
    page: int
    page_size: int
