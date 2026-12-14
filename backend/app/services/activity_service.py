"""
services/activity_service.py
-----------------------------
Every meaningful mutation on a lead writes one consistent activity row.

log_activity only adds the row: the caller commits the change and its
activity together, so they succeed or fail as one (spec §4.1).
"""

from typing import Optional

from sqlalchemy.orm import Session

from app.models import ActivityLog, Lead


def log_activity(
    db: Session,
    *,
    lead: Lead,
    action: str,
    actor_id: Optional[str] = None,
    detail: Optional[str] = None,
) -> ActivityLog:
    entry = ActivityLog(
        workspace_id=lead.workspace_id,
        lead_id=lead.id,
        actor_id=actor_id,
        action=action,
        detail=detail,
    )
    db.add(entry)
    return entry
