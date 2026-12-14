"""routers/pipeline.py: GET /api/pipeline (spec §4.2 board, §7.6).

Takes the Leads list filters. `?status=x&offset=50` loads more of one column
(offset applies to every returned column).
Logic in services/home_service.py.
"""

from typing import Annotated, List

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import LeadFilters, PipelineColumn
from app.services import home_service

router = APIRouter(prefix="/api", tags=["board"])


@router.get("/pipeline", response_model=List[PipelineColumn])
def pipeline(
    filters: Annotated[LeadFilters, Query()],
    offset: int = Query(0, ge=0, le=100000),
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    return home_service.pipeline(db, ctx, filters, offset=offset)
