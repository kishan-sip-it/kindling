"""routers/me.py: the signed-in user's own account (spec §4.2 `Me`)."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.config import LOCAL_ENVS, get_settings
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.models import User, Workspace
from app.schemas import AuthResult, MeOut, MeUpdate, PasswordChange, WorkspaceBrief
from app.security.ratelimit import enforce, make_key
from app.security.sessions import set_session_cookie
from app.services import calendar_service, user_service
from app.workspace_settings import read_settings

router = APIRouter(prefix="/api/me", tags=["me"])

PASSWORD_CHANGE_LIMIT = 10
PASSWORD_CHANGE_WINDOW_S = 15 * 60


def me_out(user: User, workspace: Workspace) -> MeOut:
    return MeOut(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        role=user.role,
        timezone=user.timezone,
        must_change_password=user.must_change_password,
        prefs=user.prefs or {},
        workspace=WorkspaceBrief(
            id=workspace.id,
            name=workspace.name,
            is_demo=workspace.is_demo,
            expires_at=workspace.expires_at,
            settings=read_settings(workspace),
        ),
    )


@router.get("", response_model=MeOut)
def get_me(ctx: Ctx = Depends(get_ctx)):
    return me_out(ctx.user, ctx.workspace)


@router.patch("", response_model=MeOut)
def update_me(payload: MeUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    user = user_service.update_me(db, ctx.user, payload.full_name, payload.timezone, payload.prefs)
    return me_out(user, ctx.workspace)


@router.post("/password", response_model=AuthResult)
def change_password(
    payload: PasswordChange, response: Response, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)
):
    now = datetime.now(UTC)
    # Guessing the current password through this route is rate limited too.
    enforce(db, make_key("password_change", str(ctx.user.id)), PASSWORD_CHANGE_LIMIT, PASSWORD_CHANGE_WINDOW_S, now)
    user = user_service.change_password(db, ctx.user, payload.current_password, payload.new_password)
    # Every other session ended with the token_version bump; this one goes on.
    set_session_cookie(response, user, now)
    return AuthResult(user=me_out(user, ctx.workspace))


@router.post("/calendar-token")
def calendar_token(request: Request, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """A new private calendar feed URL, shown once; the previous URL stops working."""
    token = calendar_service.rotate_token(db, ctx.user)
    url = request.url_for("calendar_feed", token=token)
    if get_settings().app_env not in LOCAL_ENVS:
        url = url.replace(scheme="https")  # hosted behind TLS; the proxy speaks http to the app
    return {"url": str(url)}
