"""schemas: request/response models for the API.

common.py   shared types (Email, UserBrief) plus auth, account and users
leads.py    leads, list filters and counts
activities.py timeline and activities
Everything is re-exported here, so `from app.schemas import X` keeps working.
"""

from app.schemas.activities import (
    ActivityCreate,
    ActivityUpdate,
    NoteCreate,
    NoteOut,
    TimelineOut,
)
from app.schemas.common import (
    AuthResult,
    Email,
    LoginRequest,
    MeOut,
    MeUpdate,
    OkOut,
    PasswordChange,
    UserBrief,
    UserCreate,
    UserOut,
    WorkspaceBrief,
    user_brief,
)
from app.schemas.leads import (
    DuplicateOut,
    LeadAssignUpdate,
    LeadCounts,
    LeadCreate,
    LeadCreated,
    LeadDetailOut,
    LeadFilters,
    LeadListOut,
    LeadOut,
    LeadStatusOut,
    LeadStatusUpdate,
    LeadUpdate,
    PublicLeadCreate,
    RelatedOut,
    duplicate_out,
    lead_fields,
    lead_out,
)

__all__ = [
    "ActivityCreate", "ActivityUpdate", "AuthResult", "DuplicateOut", "Email", "LeadAssignUpdate",
    "LeadCounts", "LeadCreate", "LeadCreated", "LeadDetailOut", "LeadFilters", "LeadListOut", "LeadOut",
    "LeadStatusOut", "LeadStatusUpdate", "LeadUpdate", "LoginRequest", "MeOut", "MeUpdate", "NoteCreate",
    "NoteOut", "OkOut", "PasswordChange", "PublicLeadCreate", "RelatedOut", "TimelineOut", "UserBrief",
    "UserCreate", "UserOut", "WorkspaceBrief", "duplicate_out", "lead_fields", "lead_out", "user_brief",
]
