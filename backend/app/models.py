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
"""

import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    TypeDecorator,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from app.db_base import Base

MAIN_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001"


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

    assigned_leads = relationship("Lead", back_populates="assigned_to", foreign_keys="Lead.assigned_to_id")


class Lead(Base):
    __tablename__ = "leads"
    __table_args__ = (CheckConstraint(_in_check("status", LEAD_STATUSES), name="ck_leads_status"),)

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

    notes = relationship("Note", back_populates="lead", cascade="all, delete-orphan", order_by="Note.created_at.desc()")
    activity = relationship("ActivityLog", back_populates="lead", cascade="all, delete-orphan", order_by="ActivityLog.created_at.desc()")


class Note(Base):
    __tablename__ = "notes"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    lead_id = Column(GUID(), ForeignKey("leads.id"), nullable=False)
    author_id = Column(GUID(), ForeignKey("users.id"), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    lead = relationship("Lead", back_populates="notes")
    author = relationship("User")


class ActivityLog(Base):
    __tablename__ = "activity_log"

    id = Column(GUID(), primary_key=True, default=uuid.uuid4)
    workspace_id = workspace_fk()
    lead_id = Column(GUID(), ForeignKey("leads.id"), nullable=False)
    actor_id = Column(GUID(), ForeignKey("users.id"), nullable=True)  # null for the public form itself
    action = Column(String(100), nullable=False)  # "created" | "status_changed" | "assigned" | "note_added"
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    lead = relationship("Lead", back_populates="activity")
    actor = relationship("User")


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

EXPRESSION_INDEX_NAMES = frozenset(
    {
        "ux_users_email_lower",
        "ix_leads_email_lower",
        "ix_leads_created_at",
        "ix_notes_lead_created",
        "ix_activity_log_lead_created",
        "ix_leads_ws_created",
    }
)
