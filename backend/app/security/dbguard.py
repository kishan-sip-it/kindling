"""dbguard.py: refuse to serve from the wrong database (spec §6.2.10).

On the first request of each process the API reads app_meta.db_env:
  - APP_ENV=preview needs db_env = 'preview' (a missing app_meta table,
    i.e. an un-migrated database, is a mismatch too);
  - APP_ENV=production needs db_env absent or 'production';
  - test and development skip the check.
Otherwise every /api route except /api/health answers 503 wrong_database,
so a preview pointed at production by mistake serves and writes nothing.
A success is cached for the life of the process; a failure is re-checked
on the next request (and logged once per process).
"""

from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session

from app.config import LOCAL_ENVS
from app.errors import AppError

logger = logging.getLogger("kindling")

DB_ENV_KEY = "db_env"
_MISSING_TABLE = object()

_ok_envs: set[str] = set()
_logged_envs: set[str] = set()


def reset_cache() -> None:
    """Forget cached results (tests)."""
    _ok_envs.clear()
    _logged_envs.clear()


def _read_marker(db: Session) -> object:
    try:
        # A savepoint, so a missing table does not break the request's transaction.
        with db.begin_nested():
            return db.execute(text("SELECT value FROM app_meta WHERE key = :k"), {"k": DB_ENV_KEY}).scalar()
    except ProgrammingError:
        return _MISSING_TABLE


def _matches(app_env: str, marker: object) -> bool:
    if app_env == "preview":
        return marker == "preview"
    if app_env == "production":
        return marker is None or marker is _MISSING_TABLE or marker == "production"
    return False


def check(db: Session, app_env: str) -> None:
    if app_env in LOCAL_ENVS or app_env in _ok_envs:
        return
    marker = _read_marker(db)
    if _matches(app_env, marker):
        _ok_envs.add(app_env)
        return
    if app_env not in _logged_envs:
        _logged_envs.add(app_env)
        found = "no app_meta table" if marker is _MISSING_TABLE else f"db_env={marker!r}"
        logger.error("wrong_database: APP_ENV=%s but the database has %s; serving 503", app_env, found)
    raise AppError(
        503,
        "wrong_database",
        "This server is connected to the wrong database, so it is not serving requests.",
    )
