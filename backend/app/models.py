"""
models.py
---------
Data model for the lead management app.

- Workspace: the tenant. Every other row carries workspace_id; production
  data lives in `main` (MAIN_WORKSPACE_ID), each demo visitor gets its own.
- User: admin or member, with hashed password.
- Lead: the core entity — status pipeline + optional assignment to a User.
- Note: timestamped notes a user adds to a lead.
- ActivityLog: an append-only audit trail — every status change, assignment
  change, and note addition writes a row here automatically (see
  services/activity_service.py), so "who did what, when" is always answerable
  without reconstructing it from other tables.
- Task: a follow-up (the lead's next step), optionally linked to a lead.
- Notification: an in-app notification for one user (the bell).
- Tag: a workspace label (name + one of 8 swatches) on leads, via lead_tags.
- SavedView: a named Leads filter, personal or shared with the workspace.
"""

import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    PrimaryKeyConstraint,
    String,
    Table,
    Text,
    TypeDecorator,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from app.db_base import Base

MAIN_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001"
DEFAULT_TIMEZONE = "Asia/Kolkata"


def utcnow() -> datetime:
    return datetime.now(UTC)


class GUID(TypeDecorator):
    """UUID stored as CHAR(36), the type v1 production uses for every id.

    impl is CHAR(36) itself: with psycopg 3, dialect.type_descriptor(CHAR)
    turns into VARCHAR, which would not match the production columns.
    Loaded values are uuid.UUID, so new rows default to uuid.uuid4() too:
    a str id would give the same row a second identity-map key."""
    impl = CHAR(36)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return str(value) if value is not None else None

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return uuid.UUID(value) if not isinstance(value, uuid.UUID) else value


class UserRole(str, enum.Enum):
    """Python-side validation only; the column is varchar + CHECK (migration 0002)."""
    admin = "admin"
    member = "member"


class LeadStatus(str, enum.Enum):
    """Python-side validation only; the column is varchar + CHECK (migration 0002)."""
    new = "new"
    contacted = "contacted"
    qualified = "qualified"
    won = "won"
    lost = "lost"


USER_ROLES = tuple(r.value for r in UserRole)
LEAD_STATUSES = tuple(s.value for s in LeadStatus)
OPEN_STATUSES = ("new", "contacted", "qualified")

# Schema-validated only (v1 rows may hold other text), spec §3.2 0005.
LEAD_SOURCES = ("website", "manual", "import", "referral", "event", "other")
# Activity kinds (CHECK in migration 0006) and outcomes (schema-validated).
ACTIVITY_KINDS = ("note", "call", "email", "meeting", "whatsapp")
ACTIVITY_OUTCOMES = ("connected", "no_answer", "left_voicemail", "replied", "meeting_booked")
# Migration 0007 (CHECK constraints).
TASK_KINDS = ("call", "email", "meeting", "todo")
NOTIFICATION_KINDS = ("assigned", "stage_changed_by_other", "new_web_lead", "task_overdue")
# Migration 0008 (CHECK constraint): the 8 tag swatches.
TAG_COLORS = ("gold", "amber", "orange", "ember", "rose", "sky", "teal", "stone")


def _in_check(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def workspace_fk() -> Column:
    """workspace_id on a tenant table. The server default (main) only exists
    so the v1 API can keep inserting rows during cutover (spec §3.1); v2 code
    always sets workspace_id explicitly."""
    return Column(
        GUID(),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        server_default=MAIN_WORKSPACE_ID,
    )


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    name = Column(String(120), nullable=False)
    slug = Column(String(60), nullable=False, unique=True)
    # Never writable through the API: only demo workspaces can be deleted
    # (trigger workspaces_protect_real, migration 0003).
    is_demo = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    expires_at = Column(DateTime(timezone=True), nullable=True)
    settings = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    public_form_key = Column(String(32), nullable=False, unique=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint(_in_check("role", USER_ROLES), name="ck_users_role"),)

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    email = Column(String(255), nullable=False)  # stored lowercased; unique on lower(email)
    full_name = Column(String(255), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(16), nullable=False, default=UserRole.member.value)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    # Migration 0004. Server defaults keep v1 inserts valid during cutover (spec §3.1).
    # A session token is valid only while its `tv` claim equals token_version.
    token_version = Column(Integer, nullable=False, default=0, server_default=text("0"))
    must_change_password = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    timezone = Column(String(64), nullable=False, default=DEFAULT_TIMEZONE, server_default=DEFAULT_TIMEZONE)
    calendar_token_hash = Column(CHAR(64), nullable=True, unique=True)
    password_login_enabled = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    prefs = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))

    assigned_leads = relationship("Lead", back_populates="assigned_to", foreign_keys="Lead.assigned_to_id")


class Lead(Base):
    __tablename__ = "leads"
    __table_args__ = (
        CheckConstraint(_in_check("status", LEAD_STATUSES), name="ck_leads_status"),
        CheckConstraint("value_amount >= 0", name="ck_leads_value_amount"),
    )

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    name = Column(String(255), nullable=False)
    email = Column(String(255), nullable=False, index=True)
    phone = Column(String(50), nullable=True)
    company = Column(String(255), nullable=True)
    company_size = Column(String(50), nullable=True)
    message = Column(Text, nullable=True)  # original inquiry text from the public capture form
    source = Column(String(100), default="website")
    status = Column(String(20), nullable=False, default=LeadStatus.new.value, index=True)

    assigned_to_id = Column(GUID(), ForeignKey("users.id"), nullable=True, index=True)
    assigned_to = relationship("User", back_populates="assigned_leads", foreign_keys=[assigned_to_id])

    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    # Migration 0005: deal fields, stage clock, response clock, attribution, archive.
    value_amount = Column(Numeric(12, 2), nullable=True)
    currency = Column(CHAR(3), nullable=True)  # stamped from the workspace setting with value_amount
    expected_close_date = Column(Date, nullable=True)
    lost_reason = Column(String(120), nullable=True)
    stage_changed_at = Column(DateTime(timezone=True), nullable=True)
    last_activity_at = Column(DateTime(timezone=True), nullable=True)
    first_response_at = Column(DateTime(timezone=True), nullable=True)
    utm_source = Column(String(100), nullable=True)
    utm_medium = Column(String(100), nullable=True)
    utm_campaign = Column(String(100), nullable=True)
    referrer = Column(String(500), nullable=True)
    landing_path = Column(String(300), nullable=True)
    archived_at = Column(DateTime(timezone=True), nullable=True)
    created_by_id = Column(GUID(), ForeignKey("users.id", name="fk_leads_created_by_id"), nullable=True)
    created_by = relationship("User", foreign_keys=[created_by_id])

    # Loaded with every lead query (one extra SELECT per query, never per row),
    # so lists, board, Today and export all show tags without an N+1.
    tags = relationship("Tag", secondary="lead_tags", lazy="selectin",
                        order_by=lambda: [func.lower(Tag.name), Tag.id])

    notes = relationship("Note", back_populates="lead", cascade="all, delete-orphan", order_by="Note.created_at.desc()")
    activity = relationship("ActivityLog", back_populates="lead", cascade="all, delete-orphan", order_by="ActivityLog.created_at.desc()")


class Note(Base):
    """A human timeline entry ("activity"): a note, call, email, meeting or
    WhatsApp, with an optional outcome. v1 notes are kind "note"."""

    __tablename__ = "notes"
    __table_args__ = (CheckConstraint(_in_check("kind", ACTIVITY_KINDS), name="ck_notes_kind"),)

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    lead_id = Column(GUID(), ForeignKey("leads.id"), nullable=False)
    author_id = Column(GUID(), ForeignKey("users.id"), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    # Migration 0006. Server defaults keep v1 note inserts valid during cutover (spec §3.1).
    kind = Column(String(16), nullable=False, default="note", server_default="note")
    outcome = Column(String(32), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())
    edited_at = Column(DateTime(timezone=True), nullable=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)  # soft delete; hidden from the timeline

    lead = relationship("Lead", back_populates="notes")
    author = relationship("User")


class ActivityLog(Base):
    __tablename__ = "activity_log"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    lead_id = Column(GUID(), ForeignKey("leads.id"), nullable=False)
    actor_id = Column(GUID(), ForeignKey("users.id"), nullable=True)  # null for the public form itself
    # created | status_changed | lost | assigned | unassigned | updated | archived |
    # restored | imported | task_completed; v1 also wrote note_added.
    action = Column(String(100), nullable=False)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    # Migration 0006: structured details, e.g. {"from": "new", "to": "contacted"}.
    meta = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))

    lead = relationship("Lead", back_populates="activity")
    actor = relationship("User")


class Task(Base):
    """A follow-up: the lead's next step (migration 0007). A date-only task
    (due_has_time false) is due at 23:59:59 in the assignee's timezone."""

    __tablename__ = "tasks"
    __table_args__ = (CheckConstraint(_in_check("kind", TASK_KINDS), name="ck_tasks_kind"),)

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = Column(GUID(), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    lead_id = Column(GUID(), ForeignKey("leads.id", ondelete="CASCADE"), nullable=True)
    assignee_id = Column(GUID(), ForeignKey("users.id"), nullable=False)
    created_by_id = Column(GUID(), ForeignKey("users.id"), nullable=False)
    title = Column(String(200), nullable=False)
    kind = Column(String(16), nullable=False, default="todo", server_default="todo")
    due_at = Column(DateTime(timezone=True), nullable=True)
    due_has_time = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    done_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow,
                        server_default=func.now())

    # The database deletes a lead's tasks with it (ON DELETE CASCADE).
    lead = relationship("Lead")
    assignee = relationship("User", foreign_keys=[assignee_id])


class Notification(Base):
    """An in-app notification for one user (migration 0007)."""

    __tablename__ = "notifications"
    __table_args__ = (CheckConstraint(_in_check("kind", NOTIFICATION_KINDS), name="ck_notifications_kind"),)

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = Column(GUID(), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(32), nullable=False)
    lead_id = Column(GUID(), ForeignKey("leads.id", ondelete="CASCADE"), nullable=True)
    task_id = Column(GUID(), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True)
    actor_id = Column(GUID(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body = Column(String(300), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())
    read_at = Column(DateTime(timezone=True), nullable=True)

    actor = relationship("User", foreign_keys=[actor_id])


class AuditEvent(Base):
    """Admin actions in a workspace (Team page audit list). services/audit.py writes these."""

    __tablename__ = "audit_events"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = Column(GUID(), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    actor_id = Column(GUID(), ForeignKey("users.id"), nullable=True)
    action = Column(String(40), nullable=False)
    target_user_id = Column(CHAR(36), nullable=True)
    meta = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())


# Migration 0008. A lead-tag link carries no workspace_id: both ends are
# tenant rows, and every query reaches it through a scoped Lead or Tag.
lead_tags = Table(
    "lead_tags",
    Base.metadata,
    Column("lead_id", GUID(), ForeignKey("leads.id", name="fk_lead_tags_lead_id", ondelete="CASCADE"),
           nullable=False),
    Column("tag_id", GUID(), ForeignKey("tags.id", name="fk_lead_tags_tag_id", ondelete="CASCADE"),
           nullable=False),
    PrimaryKeyConstraint("lead_id", "tag_id", name="pk_lead_tags"),
)


class Tag(Base):
    """A workspace label on leads (migration 0008). Names are unique per
    workspace, case-insensitively (index ux_tags_ws_name_lower)."""

    __tablename__ = "tags"
    __table_args__ = (CheckConstraint(_in_check("color", TAG_COLORS), name="ck_tags_color"),)

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = Column(GUID(), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(40), nullable=False)
    color = Column(String(16), nullable=False)


class SavedView(Base):
    """A named Leads filter (migration 0008): `query` holds the list's query
    parameters. Personal views are visible to their owner only; shared views
    to the whole workspace (editable by admins)."""

    __tablename__ = "saved_views"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = Column(GUID(), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    owner_id = Column(GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(60), nullable=False)
    query = Column(JSONB, nullable=False)
    shared = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    position = Column(Integer, nullable=False, default=0, server_default=text("0"))
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now())


class RateLimit(Base):
    """Fixed-window counters (security/ratelimit.py). Not a tenant table."""

    __tablename__ = "rate_limits"

    key = Column(String(200), primary_key=True)  # "<scope>:<sha256 hex>", never over 200 chars
    window_start = Column(DateTime(timezone=True), nullable=False)
    count = Column(Integer, nullable=False)


class AppMeta(Base):
    """Database-wide facts, such as db_env for the wrong-database guard. Not a tenant table."""

    __tablename__ = "app_meta"

    key = Column(String(64), primary_key=True)
    value = Column(String(200), nullable=False)


# Expression and DESC indexes (migration 0002). alembic/env.py skips these by
# name in autogenerate/check; tests/test_migrations.py asserts them in pg_indexes.
Index("ux_users_email_lower", func.lower(User.email), unique=True)
Index("ix_leads_email_lower", func.lower(Lead.email))
Index("ix_leads_created_at", Lead.created_at.desc())
Index("ix_notes_lead_created", Note.lead_id, Note.created_at.desc())
Index("ix_activity_log_lead_created", ActivityLog.lead_id, ActivityLog.created_at.desc())
Index("ix_leads_ws_created", Lead.workspace_id, Lead.created_at.desc())

# Plain workspace indexes (migration 0003).
Index("ix_leads_ws_status", Lead.workspace_id, Lead.status)
Index("ix_leads_ws_assigned", Lead.workspace_id, Lead.assigned_to_id)
Index("ix_users_workspace_id", User.workspace_id)

# Migration 0004 (DESC, so skipped by alembic check like the ones above).
Index("ix_audit_events_ws_created", AuditEvent.workspace_id, AuditEvent.created_at.desc())

# Migrations 0005 and 0006.
Index("ix_leads_ws_last_activity", Lead.workspace_id, Lead.last_activity_at)
Index("ix_leads_ws_active", Lead.workspace_id, postgresql_where=Lead.archived_at.is_(None))
Index("ix_notes_lead_occurred", Note.lead_id, Note.occurred_at.desc())

# Migration 0007.
Index("ix_tasks_ws_assignee_done_due", Task.workspace_id, Task.assignee_id, Task.done_at, Task.due_at)
Index("ix_tasks_lead_id", Task.lead_id)
Index("ix_notifications_user_read_created", Notification.user_id, Notification.read_at,
      Notification.created_at.desc())

# Migration 0008.
Index("ux_tags_ws_name_lower", Tag.workspace_id, func.lower(Tag.name), unique=True)
Index("ix_lead_tags_tag_id", lead_tags.c.tag_id)
Index("ix_saved_views_ws_owner", SavedView.workspace_id, SavedView.owner_id)

EXPRESSION_INDEX_NAMES = frozenset(
    {
        "ux_users_email_lower",
        "ix_leads_email_lower",
        "ix_leads_created_at",
        "ix_notes_lead_created",
        "ix_activity_log_lead_created",
        "ix_leads_ws_created",
        "ix_audit_events_ws_created",
        "ix_leads_ws_active",  # partial index
        "ix_notes_lead_occurred",
        "ix_notifications_user_read_created",  # DESC
        "ux_tags_ws_name_lower",
    }
)
