"""schemas.py — request/response models for the API."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field

from app.models import LeadStatus, UserRole

# --- Auth ---

class LoginRequest(BaseModel):
    # A plain string, not EmailStr: any typo must answer 401 invalid_credentials
    # like an unknown address, never a 422 that tells the two apart.
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)


class WorkspaceBrief(BaseModel):
    id: UUID
    name: str
    is_demo: bool
    expires_at: Optional[datetime] = None
    settings: Dict[str, Any]


class MeOut(BaseModel):
    """`Me` of spec §4.2: the signed-in user and their workspace."""
    id: UUID
    full_name: str
    email: str
    role: UserRole
    timezone: str
    must_change_password: bool
    prefs: Dict[str, Any]
    workspace: WorkspaceBrief


class AuthResult(BaseModel):
    user: MeOut


class MeUpdate(BaseModel):
    full_name: Optional[str] = Field(None, max_length=255)
    timezone: Optional[str] = Field(None, max_length=64)
    prefs: Optional[Dict[str, Any]] = None


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(max_length=1024)


class OkOut(BaseModel):
    ok: bool = True


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str
    password: str = Field(min_length=8, max_length=72)  # bcrypt reads at most 72 bytes
    role: UserRole = UserRole.member


class UserOut(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool

    class Config:
        from_attributes = True


# --- Leads ---

class PublicLeadCreate(BaseModel):
    """What the public, unauthenticated capture form submits."""
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    phone: Optional[str] = None
    company: Optional[str] = None
    company_size: Optional[str] = None
    message: Optional[str] = None


class LeadStatusUpdate(BaseModel):
    status: LeadStatus


class LeadAssignUpdate(BaseModel):
    assigned_to_id: Optional[UUID] = None  # null = unassign


class NoteCreate(BaseModel):
    content: str = Field(min_length=1)


class NoteOut(BaseModel):
    id: UUID
    content: str
    author_id: UUID
    author_name: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ActivityOut(BaseModel):
    id: UUID
    action: str
    detail: Optional[str] = None
    actor_id: Optional[UUID] = None
    actor_name: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class LeadOut(BaseModel):
    id: UUID
    name: str
    email: EmailStr
    phone: Optional[str] = None
    company: Optional[str] = None
    company_size: Optional[str] = None
    message: Optional[str] = None
    source: str
    status: LeadStatus
    assigned_to_id: Optional[UUID] = None
    assigned_to_name: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class LeadDetailOut(LeadOut):
    notes: List[NoteOut] = []
    activity: List[ActivityOut] = []


class PaginatedLeads(BaseModel):
    items: List[LeadOut]
    total: int
    page: int
    page_size: int
    total_pages: int
