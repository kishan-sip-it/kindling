"""routers/calendar.py: GET /api/cal/{token}.ics, the private iCal feed of
one person's open tasks (spec §4.2). No session: the unguessable token in
the URL is the credential (services/calendar_service.py)."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.services import calendar_service

router = APIRouter(prefix="/api/cal", tags=["calendar"])


@router.get("/{token}.ics", name="calendar_feed")
def calendar_feed(token: str, db: Session = Depends(get_db)):
    body = calendar_service.feed(db, token, timeutil.utcnow())
    return Response(body, media_type="text/calendar; charset=utf-8", headers={
        "Content-Disposition": 'inline; filename="kindling.ics"',
        # Private to this person: no shared caches, no referrer leaks of the URL.
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
    })
