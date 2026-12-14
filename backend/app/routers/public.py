"""routers/public.py: the unauthenticated lead-capture endpoints (spec §4.2 Public).

GET  /api/public/forms/{form_key}        workspace name + time-trap token
POST /api/public/forms/{form_key}/leads  hosted form (needs X-Kindling like any POST)
POST /api/public/leads                   legacy v1 embed: main's form, no X-Kindling,
                                         open CORS (app/main.py), no time trap

Accepted and silently dropped submissions both answer 202 {"ok": true}, so a
bot learns nothing and no lead data is ever echoed to an anonymous caller.
Dropped: honeypot `website` filled, token invalid/younger than 2.5 s/older
than 24 h (hosted form only), sandbox at its 500-lead cap. Limits: 5 per
10 min per IP hash per form (every submission counts), 200 accepted per day
per workspace; both answer 429.
"""

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.errors import AppError
from app.models import Workspace
from app.schemas import PublicLeadIn
from app.security import ratelimit
from app.services import form_tokens, lead_service, workspace_service

router = APIRouter(prefix="/api/public", tags=["public"])

PER_IP_LIMIT, PER_IP_WINDOW_S = 5, 10 * 60
PER_WORKSPACE_LIMIT, PER_WORKSPACE_WINDOW_S = 200, 24 * 60 * 60
OK = {"ok": True}


def _workspace(db: Session, form_key: str) -> Workspace:
    ws = workspace_service.by_form_key(db, form_key, timeutil.utcnow())
    if ws is None:
        raise AppError(404, "form_not_found", "This form link doesn't work any more. Ask for a new one.")
    return ws


def _submit(db: Session, request: Request, ws: Workspace, payload: PublicLeadIn, via: str,
            check_token: bool) -> dict:
    now = timeutil.utcnow()
    ratelimit.enforce(db, ratelimit.make_key("form", ratelimit.ip_hash(request), str(ws.id)),
                      PER_IP_LIMIT, PER_IP_WINDOW_S, now)
    if payload.website and payload.website.strip():
        return OK  # honeypot
    if check_token and not form_tokens.is_fresh(payload.t, now):
        return OK  # too fast, forged or stale
    if lead_service.sandbox_full(db, ws):
        return OK
    ratelimit.enforce(db, ratelimit.make_key("form_ws", str(ws.id)), PER_WORKSPACE_LIMIT,
                      PER_WORKSPACE_WINDOW_S, now)
    lead_service.create_public_lead(db, ws, payload, {"via": via})
    return OK


@router.get("/forms/{form_key}")
def get_form(form_key: str, db: Session = Depends(get_db)):
    ws = _workspace(db, form_key)
    return {"workspace_name": ws.name, "issued_at_token": form_tokens.issue(timeutil.utcnow())}


@router.post("/forms/{form_key}/leads", status_code=status.HTTP_202_ACCEPTED)
def submit_form(form_key: str, payload: PublicLeadIn, request: Request, db: Session = Depends(get_db)):
    ws = _workspace(db, form_key)
    return _submit(db, request, ws, payload, via="form", check_token=True)


@router.post("/leads", status_code=status.HTTP_202_ACCEPTED)
def submit_legacy(payload: PublicLeadIn, request: Request, db: Session = Depends(get_db)):
    """v1 embeds keep working: main's form, honeypot and rate limit, no time trap."""
    ws = _workspace(db, workspace_service.MAIN_FORM_KEY)
    return _submit(db, request, ws, payload, via="legacy", check_token=False)
