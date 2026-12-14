"""
auth.py
-------
Password hashing (bcrypt) and JWT issuing/verification (PyJWT).

The request dependencies that turn a token into a user and workspace live
in app/deps.py (get_ctx, require_admin); the user lookup itself lives in
app/services/user_service.py, like every other tenant query.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import bcrypt
import jwt
from fastapi.security import OAuth2PasswordBearer

from app.config import get_settings
from app.models import UserRole

# Settings.load() already refused a missing or short (<32 bytes) key.
SECRET_KEY = get_settings().jwt_secret_key

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 12  # 12 hours

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))


def create_access_token(user_id: UUID | str, role: UserRole | str, workspace_id: UUID | str) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {"sub": str(user_id), "ws": str(workspace_id), "role": UserRole(role).value, "exp": expire}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Claims of a valid token; raises jwt.PyJWTError otherwise."""
    return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require": ["exp", "sub", "ws"]})
