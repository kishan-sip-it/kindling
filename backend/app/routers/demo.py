"""routers/demo.py: the live demo (spec §4.2 Demo, §6.3).

POST /api/demo              new sandbox, signed in as its admin. 3 per hour
                            per IP; 503 demo_busy at 300 live sandboxes.
                            Purges up to 5 expired sandboxes first.
POST /api/demo/switch-user  "View as Riya": demo workspaces only (else 403
                            not_demo); the person must be in the same sandbox.
POST /api/demo/reset        "Start over": deletes the caller's own sandbox and
                            signs them in to a fresh one.
"""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.errors import AppError
from app.routers.me import me_out
from app.schemas import AuthResult
from app.security import ratelimit
from app.security.sessions import set_session_cookie
from app.services import demo_seed, user_service

router = APIRouter(prefix="/api/demo", tags=["demo"])

DEMO_LIMIT, DEMO_WINDOW_S = 3, 60 * 60


class SwitchUserIn(BaseModel):
    user_id: UUID


def _require_demo(ctx: Ctx) -> None:
    # Only a per-visitor sandbox (it has an expiry). The shared demo-login
    # workspace (is_demo, no expiry) must never be reset (that deletes it,
    # with its fixed accounts) or switched into another person.
    if not ctx.workspace.is_demo or ctx.workspace.expires_at is None:
        raise AppError(403, "not_demo", "This only works in the demo.")


def _sign_in(response: Response, user, workspace) -> AuthResult:
    set_session_cookie(response, user, datetime.now(UTC))
    return AuthResult(user=me_out(user, workspace))


@router.post("", response_model=AuthResult)
def start_demo(request: Request, response: Response, db: Session = Depends(get_db)):
    now = timeutil.utcnow()
    ratelimit.enforce(db, ratelimit.make_key("demo", ratelimit.ip_hash(request)), DEMO_LIMIT, DEMO_WINDOW_S, now)
    demo_seed.purge_expired(db, now, demo_seed.PURGE_ON_START)
    if demo_seed.live_count(db, now) >= demo_seed.MAX_LIVE_SANDBOXES:
        raise AppError(503, "demo_busy", "The demo is busy right now. Try again in a few minutes.")
    workspace, admin = demo_seed.create_sandbox(db, now)
    return _sign_in(response, admin, workspace)


@router.post("/switch-user", response_model=AuthResult)
def switch_user(payload: SwitchUserIn, response: Response, db: Session = Depends(get_db),
                ctx: Ctx = Depends(get_ctx)):
    _require_demo(ctx)
    target = user_service.get_user(db, ctx, payload.user_id)
    if not target.is_active:
        raise AppError(422, "invalid_user", "This person is turned off. Choose someone else.", "user_id")
    return _sign_in(response, target, ctx.workspace)


@router.post("/reset", response_model=AuthResult)
def reset_demo(response: Response, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    _require_demo(ctx)
    demo_seed.delete_sandbox(db, ctx.workspace)
    workspace, admin = demo_seed.create_sandbox(db, timeutil.utcnow())
    return _sign_in(response, admin, workspace)
