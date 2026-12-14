"""routers/cron.py: GET /api/cron/daily, called once a day by Vercel cron
with `Authorization: Bearer $CRON_SECRET` (spec §4.2). Deletes expired demo
workspaces, rate-limit counters older than 1 day and notifications older
than 90 days. Without CRON_SECRET configured it always answers 401."""

import hmac
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app import timeutil
from app.config import get_settings
from app.database import get_db
from app.errors import AppError
from app.security import ratelimit
from app.services import demo_seed, notify

router = APIRouter(prefix="/api/cron", tags=["cron"])

RATE_LIMIT_KEEP = timedelta(days=1)
NOTIFICATION_KEEP = timedelta(days=90)


def _authorized(request: Request) -> bool:
    secret = get_settings().cron_secret
    if not secret:
        return False
    given = request.headers.get("authorization") or ""
    return hmac.compare_digest(given.encode("utf-8"), f"Bearer {secret}".encode("utf-8"))


@router.get("/daily")
def daily(request: Request, db: Session = Depends(get_db)):
    if not _authorized(request):
        raise AppError(401, "not_authenticated", "Sign in to continue.")
    now = timeutil.utcnow()
    purged = demo_seed.purge_expired(db, now, None)
    rate_limits = ratelimit.prune(db, now - RATE_LIMIT_KEEP)
    notifications = notify.prune_old(db, now - NOTIFICATION_KEEP)
    db.commit()
    return {"purged_workspaces": purged, "pruned_rate_limits": rate_limits,
            "pruned_notifications": notifications}
