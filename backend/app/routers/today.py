"""routers/today.py: GET /api/today (spec §4.2 Home, §7.4). Logic in services/home_service.py."""

from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import TodayOut
from app.services import home_service

router = APIRouter(prefix="/api", tags=["home"])


@router.get("/today", response_model=TodayOut)
def today(scope: Literal["me", "team"] = "me", db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return home_service.today(db, ctx, scope, timeutil.utcnow())
