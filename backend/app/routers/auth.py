"""routers/auth.py: sign in and sign out (spec §4.2 "Auth and account").

The session lives in an HttpOnly cookie (security/sessions.py). Users are
created by admins (routers/users.py) or the CLI, never here.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx
from app.errors import AppError
from app.routers.me import me_out
from app.schemas import AuthResult, LoginRequest, OkOut
from app.security.passwords import DUMMY_HASH, verify_password
from app.security.ratelimit import enforce, ip_hash, make_key
from app.security.sessions import clear_session_cookie, set_session_cookie
from app.services import user_service

router = APIRouter(prefix="/api/auth", tags=["auth"])

LOGIN_WINDOW_S = 15 * 60
LOGIN_LIMIT_PER_EMAIL = 10  # per (ip_hash, email)
LOGIN_LIMIT_PER_IP = 30

INVALID_CREDENTIALS = "That email and password don't match. Try again, or ask your admin to reset your password."


@router.post("/login", response_model=AuthResult)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = user_service.normalize_email(payload.email)
    now = datetime.now(UTC)
    ip = ip_hash(request)
    enforce(db, make_key("login_ip", ip), LOGIN_LIMIT_PER_IP, LOGIN_WINDOW_S, now)
    enforce(db, make_key("login_email", ip, email), LOGIN_LIMIT_PER_EMAIL, LOGIN_WINDOW_S, now)

    found = user_service.find_login_user(db, email)
    # Unknown emails still pay for one bcrypt check, so timing does not
    # reveal which addresses have accounts.
    password_ok = verify_password(payload.password, found[0].hashed_password if found else DUMMY_HASH)
    if found is None or not password_ok:
        raise AppError(401, "invalid_credentials", INVALID_CREDENTIALS)
    user, workspace = found
    # Only after the password verifies, so these never help guess accounts.
    if not user.is_active:
        raise AppError(403, "account_deactivated", "This account has been deactivated. Ask your admin to turn it back on.")
    if not user.password_login_enabled:
        raise AppError(403, "password_login_disabled", "This account cannot sign in with a password.")

    user_service.record_login(db, user, now)
    set_session_cookie(response, user, now)
    return AuthResult(user=me_out(user, workspace))


@router.post("/logout", response_model=OkOut)
def logout(response: Response):
    """Clears the cookie. Works without a valid session, so a stale cookie can always be dropped."""
    clear_session_cookie(response)
    return OkOut()


@router.post("/logout-all", response_model=OkOut)
def logout_all(response: Response, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """Sign out everywhere: bumps token_version, so every issued token stops working."""
    user_service.revoke_sessions(db, ctx.user)
    clear_session_cookie(response)
    return OkOut()
