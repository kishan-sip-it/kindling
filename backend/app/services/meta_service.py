"""services/meta_service.py: the app_meta marker used by the wrong-database
guard (security/dbguard.py) and `python -m app.cli mark-db` (spec §3.3)."""

from __future__ import annotations

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import MAIN_WORKSPACE_ID, AppMeta, Lead, User
from app.security.dbguard import DB_ENV_KEY


def main_workspace_has_data(db: Session) -> bool:
    # Unscoped on purpose (no request context in the CLI): mark-db must refuse
    # any database whose `main` workspace holds a real user or lead.
    has_user = db.scalar(select(exists().where(User.workspace_id == MAIN_WORKSPACE_ID)))
    has_lead = db.scalar(select(exists().where(Lead.workspace_id == MAIN_WORKSPACE_ID)))
    return bool(has_user or has_lead)


def set_db_env(db: Session, env: str) -> None:
    row = db.get(AppMeta, DB_ENV_KEY)
    if row is None:
        db.add(AppMeta(key=DB_ENV_KEY, value=env))
    else:
        row.value = env
    db.commit()
