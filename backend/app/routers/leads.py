"""
routers/leads.py
------------------
Authenticated lead endpoints (spec §4.2 Leads). Every handler here is
intentionally thin: parse the request, call a service function, shape the
response. The rules and every (workspace-scoped) query live in
services/lead_service.py; AppError subclasses become HTTP errors in
app/errors.py.

Static paths (/duplicates, /export.csv, /bulk, /import) are declared
before /{lead_id}, so they are never parsed as an id (spec §4.1).
"""

from typing import Annotated, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx, require_admin
from app.schemas import (
    BulkOut,
    BulkRequest,
    DuplicateOut,
    ImportOut,
    ImportRequest,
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
    RelatedOut,
    duplicate_out,
    lead_fields,
    lead_out,
    task_brief,
    user_brief,
)
from app.services import bulk, csv_io, import_service, lead_service
from app.workspace_settings import read_settings

router = APIRouter(prefix="/api/leads", tags=["leads"])


def _next_task(db: Session, ctx: Ctx, lead):
    return lead_service.next_tasks(db, ctx, [lead.id]).get(str(lead.id))


def _with_next_task(db: Session, ctx: Ctx, lead) -> LeadOut:
    return lead_out(lead, _next_task(db, ctx, lead))


@router.get("", response_model=LeadListOut)
def list_leads(
    filters: Annotated[LeadFilters, Query()],
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    items, total, counts = lead_service.list_leads(db, ctx, filters, page, page_size)
    nexts = lead_service.next_tasks(db, ctx, [lead.id for lead in items])
    return LeadListOut(
        items=[lead_out(lead, nexts.get(str(lead.id))) for lead in items],
        total=total, page=page, page_size=page_size, counts=LeadCounts(**counts),
    )


@router.post("", response_model=LeadCreated, status_code=status.HTTP_201_CREATED)
def create_lead(payload: LeadCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    lead, duplicates = lead_service.create_lead(db, ctx, payload)
    return LeadCreated(lead=lead_out(lead), duplicates=[duplicate_out(d) for d in duplicates])


@router.get("/duplicates", response_model=List[DuplicateOut])
def duplicates(
    email: Optional[str] = Query(None, max_length=320),
    phone: Optional[str] = Query(None, max_length=50),
    exclude_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    return [duplicate_out(d) for d in lead_service.find_duplicates(db, ctx, email, phone, exclude_id)]


@router.post("/bulk", response_model=BulkOut)
def bulk_action(payload: BulkRequest, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return bulk.apply(db, ctx, [str(i) for i in payload.ids], payload.action, payload.payload)


@router.get("/export.csv")
def export_csv(
    filters: Annotated[LeadFilters, Query()],
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    """The current filter as CSV (UTF-8 BOM, formula-escaped), streamed."""
    _, rows = lead_service.export_leads(db, ctx, filters)
    day = timeutil.local_date(timeutil.utcnow(), ctx.user.timezone).isoformat()
    return StreamingResponse(
        csv_io.export_stream(rows, read_settings(ctx.workspace)["currency"]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="kindling-leads-{day}.csv"'},
    )


@router.post("/import", response_model=ImportOut)
def import_leads(payload: ImportRequest, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return import_service.run(db, ctx, payload.rows, payload.mapping, payload.on_duplicate, payload.dry_run)


@router.get("/{lead_id}", response_model=LeadDetailOut)
def get_lead(lead_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    lead = lead_service.get_lead(db, ctx, lead_id)
    open_tasks = lead_service.open_tasks(db, ctx, lead.id)
    return LeadDetailOut(
        **lead_fields(lead, open_tasks[0] if open_tasks else None),
        created_by=user_brief(lead.created_by),
        open_tasks=[task_brief(t) for t in open_tasks],
    )


@router.patch("/{lead_id}", response_model=LeadOut)
def update_lead(lead_id: UUID, payload: LeadUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _with_next_task(db, ctx, lead_service.update_lead(db, ctx, lead_id, payload))


@router.get("/{lead_id}/related", response_model=List[RelatedOut])
def related(lead_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return lead_service.related(db, ctx, lead_id)


@router.patch("/{lead_id}/status", response_model=LeadStatusOut)
def update_status(
    lead_id: UUID, payload: LeadStatusUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)
):
    lead, open_tasks = lead_service.change_status(db, ctx, lead_id, payload.status, payload.lost_reason)
    return LeadStatusOut(**lead_fields(lead, _next_task(db, ctx, lead)), open_task_count=open_tasks)


@router.patch("/{lead_id}/assign", response_model=LeadOut)
def assign_lead(
    lead_id: UUID, payload: LeadAssignUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)
):
    return _with_next_task(db, ctx, lead_service.assign(db, ctx, lead_id, payload.assignee_id))


@router.post("/{lead_id}/archive", response_model=LeadOut)
def archive_lead(lead_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _with_next_task(db, ctx, lead_service.archive(db, ctx, lead_id))


@router.post("/{lead_id}/restore", response_model=LeadOut)
def restore_lead(lead_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _with_next_task(db, ctx, lead_service.restore(db, ctx, lead_id))


@router.delete("/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lead(lead_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    lead_service.hard_delete(db, ctx, lead_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
