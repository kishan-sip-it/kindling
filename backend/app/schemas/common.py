"""schemas/common.py: shared types plus auth, account and user schemas.

Email: trimmed and lowercased before validation, so "  Priya@Example.COM "
is valid and stored as "priya@example.com" (spec §6.2.7).
"""

from datetime import datetime
from typing import Annotated, Any, Dict, Optional
from uuid import UUID

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, EmailStr, Field
from pydantic_core import PydanticCustomError

from app.models import UserRole
from app.services.text import normalize_email

EMAIL_MAX_LENGTH = 255


def _email_length(value: str) -> str:
    if len(value) > EMAIL_MAX_LENGTH:
        raise PydanticCustomError("string_too_long", "Use at most 255 characters.")
    return value


# Every email a client sends: trimmed + lowercased, then validated, ≤255 chars.
Email = Annotated[EmailStr, BeforeValidator(normalize_email), AfterValidator(_email_length)]


class UserBrief(BaseModel):
    """{id, full_name} of an owner, author or actor."""
    id: UUID
    full_name: str


def user_brief(user) -> Optional[UserBrief]:
    return UserBrief(id=user.id, full_name=user.full_name) if user is not None else None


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
    email: Email
    full_name: str
    password: str = Field(min_length=8, max_length=72)  # bcrypt reads at most 72 bytes
    role: UserRole = UserRole.member


class UserOut(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool

    model_config = ConfigDict(from_attributes=True)
