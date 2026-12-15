"""routers/reports.py: GET /api/reports/* (spec §4.2, §7.9).

`from` and `to` are dates (inclusive) in the caller's timezone; without
them the range is this month. `owner` is me, none or a person's id. The
numbers come from services/report_service.py; every row carries a Leads
list `filter`.
"""

from datetime import date, datetime, timedelta
from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.errors import AppError
from app.services import report_service

router = APIRouter(prefix="/api/reports", tags=["reports"])

MAX_RANGE_DAYS = 1100  # about three years


def _range(ctx: Ctx, start: Optional[date], end: Optional[date]) -> tuple[datetime, datetime]:
    tz = ctx.user.timezone
    today = timeutil.local_date(timeutil.utcnow(), tz)
    if start is None:
        start = today.replace(day=1) if end is None else end.replace(day=1)
    if end is None:
        end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    if end < start:
        raise AppError(422, "invalid_range", "The end date is before the start date.", "to")
    if (end - start).days > MAX_RANGE_DAYS:
        raise AppError(422, "invalid_range", "Pick a range of three years or less.", "from")
    return timeutil.start_of_local_day(start, tz), timeutil.start_of_local_day(end + timedelta(days=1), tz)


def _report(fn: Callable[..., Any]) -> Callable[..., Any]:
    def handler(
        start: Optional[date] = Query(None, alias="from"),
        end: Optional[date] = Query(None, alias="to"),
        owner: Optional[str] = Query(None, max_length=36),
        db: Session = Depends(get_db),
        ctx: Ctx = Depends(get_ctx),
    ):
        lo, hi = _range(ctx, start, end)
        return fn(db, ctx, lo, hi, owner)

    return handler


for _path, _fn in (
    ("/summary", report_service.summary),
    ("/funnel", report_service.funnel),
    ("/sources", report_service.sources),
    ("/reps", report_service.reps),
    ("/won-by-month", report_service.won_by_month),
    ("/aging", report_service.aging),
    ("/lost-reasons", report_service.lost_reasons),
):
    router.add_api_route(_path, _report(_fn), methods=["GET"], name=f"report_{_fn.__name__}")
