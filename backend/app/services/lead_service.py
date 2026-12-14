"""
services/lead_service.py
--------------------------
Lead business logic and permission rules. Routers only parse the request,
call one of these functions and shape the response. Every query is scoped
to the caller's workspace (app/scoping.py); each change commits once,
together with its activity row.

Permission rules (v1, refined by app/policies.py in K5):
  - Admin: full access to every lead; can assign a lead to any active
    person in the workspace.
  - Member: can view every lead; can only change status or add notes on
    leads assigned to them; can self-claim an unassigned lead.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, List, Optional, Tuple

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models import MAIN_WORKSPACE_ID, Lead, LeadStatus, Note, User, UserRole
from app.schemas import PublicLeadCreate
from app.scoping import get_or_404, scoped
from app.services.activity_service import log_activity

if TYPE_CHECKING:
    from app.deps import Ctx


class PermissionDenied(AppError):
    """A business-rule permission violation (HTTP 403)."""

    def __init__(self, message: str):
        super().__init__(403, "forbidden", message)


def create_public_lead(db: Session, data: PublicLeadCreate) -> Lead:
    """The legacy v1 public endpoint always writes into workspace main
    (per-workspace forms come with form keys)."""
    lead = Lead(
        workspace_id=MAIN_WORKSPACE_ID,
        name=data.name,
        email=data.email,
        phone=data.phone,
        company=data.company,
        company_size=data.company_size,
        message=data.message,
        source="website",
        status=LeadStatus.new.value,
    )
    db.add(lead)
    db.flush()
    log_activity(db, lead=lead, action="created", detail="Submitted via public capture form", actor_id=None)
    db.commit()
    db.refresh(lead)
    return lead


def list_leads(
    db: Session,
    ctx: "Ctx",
    status_filter: Optional[LeadStatus] = None,
    assigned_to_id: Optional[object] = None,
    search: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Tuple[List[Lead], int]:
    query = scoped(db, Lead, ctx)
    if status_filter:
        query = query.where(Lead.status == LeadStatus(status_filter).value)
    if assigned_to_id:
        query = query.where(Lead.assigned_to_id == str(assigned_to_id))
    if search:
        like = f"%{search}%"
        query = query.where(or_(Lead.name.ilike(like), Lead.email.ilike(like), Lead.company.ilike(like)))

    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    items = db.scalars(
        query.order_by(Lead.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return list(items), int(total or 0)


def get_lead(db: Session, ctx: "Ctx", lead_id: object) -> Lead:
    return get_or_404(db, Lead, lead_id, ctx, "lead_not_found")


def _can_modify(lead: Lead, actor: User) -> bool:
    if actor.role == UserRole.admin.value:
        return True
    return lead.assigned_to_id == actor.id


def update_status(db: Session, ctx: "Ctx", lead: Lead, new_status: LeadStatus) -> Lead:
    if not _can_modify(lead, ctx.user):
        raise PermissionDenied("You can only update leads assigned to you.")

    old_status = lead.status
    lead.status = LeadStatus(new_status).value
    log_activity(
        db, lead=lead, action="status_changed",
        detail=f"{LeadStatus(old_status).value} → {LeadStatus(new_status).value}", actor_id=ctx.user.id,
    )
    db.commit()
    db.refresh(lead)
    return lead


def assign_lead(db: Session, ctx: "Ctx", lead: Lead, target_user_id: Optional[object]) -> Lead:
    actor = ctx.user
    if actor.role != UserRole.admin.value:
        # Members may only self-claim a currently-unassigned lead.
        if lead.assigned_to_id is not None:
            raise PermissionDenied("This lead is already assigned — only an admin can reassign it.")
        if str(target_user_id) != str(actor.id):
            raise PermissionDenied("Members can only assign leads to themselves.")

    if target_user_id is not None:
        target = db.scalars(scoped(db, User, ctx).where(User.id == str(target_user_id))).one_or_none()
        if target is None or not target.is_active:
            raise AppError(422, "invalid_assignee", "Choose an active person in this workspace.", "assigned_to_id")

    lead.assigned_to_id = target_user_id
    log_activity(
        db, lead=lead, action="assigned",
        detail=f"Assigned to {target_user_id}" if target_user_id else "Unassigned",
        actor_id=actor.id,
    )
    db.commit()
    db.refresh(lead)
    return lead


def add_note(db: Session, ctx: "Ctx", lead: Lead, content: str) -> Note:
    if not _can_modify(lead, ctx.user):
        raise PermissionDenied("You can only add notes to leads assigned to you.")

    note = Note(workspace_id=lead.workspace_id, lead_id=lead.id, author_id=ctx.user.id, content=content)
    db.add(note)
    log_activity(db, lead=lead, action="note_added", detail=content[:120], actor_id=ctx.user.id)
    db.commit()
    db.refresh(note)
    return note
