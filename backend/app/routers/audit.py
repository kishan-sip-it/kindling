"""routers/audit.py: admin actions in the caller's workspace, newest first (spec §4.2)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, require_admin
from app.schemas import AuditListOut
from app.services import audit

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("", response_model=AuditListOut)
def list_audit(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(require_admin),
):
    items, total = audit.list_events(db, ctx, page, page_size)
    return AuditListOut(items=items, total=total, page=page, page_size=page_size)
