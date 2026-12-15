"""schemas: request/response models for the API.

common.py   shared types (Email, UserBrief) plus auth, account and users
leads.py    leads, list filters and counts
activities.py timeline and activities
tasks.py    follow-up tasks
tags.py     tags and saved views
bulk.py     bulk actions and CSV import
home.py     Today, pipeline and notifications
team.py     team admin, workspace settings and audit
Everything is re-exported here, so `from app.schemas import X` keeps working.
"""

from app.schemas.activities import (
    ActivityCreate,
    ActivityUpdate,
    NextTaskIn,
    NoteCreate,
    NoteOut,
    TimelineOut,
)
from app.schemas.bulk import (
    IMPORT_FIELDS,
    BulkOut,
    BulkRequest,
    ImportOut,
    ImportRequest,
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
    WorkspaceBrief,
    user_brief,
)
from app.schemas.home import (
    NotificationListOut,
    NotificationOut,
    NotificationRead,
    PipelineColumn,
    TodayKpis,
    TodayOut,
    UnreadCountOut,
    WaitingLeadOut,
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
    PublicLeadIn,
    RelatedOut,
    TagBrief,
    duplicate_out,
    lead_fields,
    lead_out,
    task_brief,
)
from app.schemas.tags import TagCreate, TagOut, TagUpdate, ViewCreate, ViewOut, ViewUpdate
from app.schemas.tasks import (
    TaskComplete,
    TaskCreate,
    TaskLead,
    TaskListOut,
    TaskOut,
    TaskSnooze,
    TaskUpdate,
    task_out,
)
from app.schemas.team import (
    AuditEventOut,
    AuditListOut,
    DeactivateOut,
    DeactivateRequest,
    FormKeyOut,
    InviteOut,
    OneTimePasswordOut,
    TeamUserOut,
    UserInvite,
    UserUpdate,
    WorkspaceOut,
    WorkspaceUpdate,
)

__all__ = [
    "ActivityCreate", "ActivityUpdate", "AuthResult", "DuplicateOut", "Email", "LeadAssignUpdate",
    "LeadCounts", "LeadCreate", "LeadCreated", "LeadDetailOut", "LeadFilters", "LeadListOut", "LeadOut",
    "LeadStatusOut", "LeadStatusUpdate", "LeadUpdate", "LoginRequest", "MeOut", "MeUpdate", "NoteCreate",
    "NoteOut", "OkOut", "PasswordChange", "PublicLeadCreate", "PublicLeadIn", "RelatedOut", "TimelineOut", "UserBrief",
    "WorkspaceBrief", "duplicate_out", "lead_fields", "lead_out", "user_brief",
    "NotificationListOut", "NotificationOut", "NotificationRead", "PipelineColumn", "TodayKpis", "TodayOut",
    "UnreadCountOut", "WaitingLeadOut", "TaskComplete", "TaskCreate", "TaskLead", "TaskListOut", "TaskOut",
    "TaskSnooze", "TaskUpdate", "task_brief", "task_out", "NextTaskIn",
    "AuditEventOut", "AuditListOut", "DeactivateOut", "DeactivateRequest", "FormKeyOut", "InviteOut",
    "OneTimePasswordOut", "TeamUserOut", "UserInvite", "UserUpdate", "WorkspaceOut", "WorkspaceUpdate",
    "IMPORT_FIELDS", "BulkOut", "BulkRequest", "ImportOut", "ImportRequest", "TagBrief",
    "TagCreate", "TagOut", "TagUpdate", "ViewCreate", "ViewOut", "ViewUpdate",
]
