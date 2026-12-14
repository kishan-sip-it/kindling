"""routers/notifications.py: the bell (spec §4.2 notifications).

Reading the list also creates the caller's missing task_overdue
notifications (services/notify.py), so no cron is needed.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import NotificationListOut, NotificationOut, NotificationRead, UnreadCountOut, user_brief
from app.services import notify

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", response_model=NotificationListOut)
def list_notifications(unread: bool = False, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    items, unread_count = notify.list_notifications(db, ctx, timeutil.utcnow(), unread_only=unread)
    return NotificationListOut(
        items=[
            NotificationOut(id=n.id, kind=n.kind, body=n.body, lead_id=n.lead_id, task_id=n.task_id,
                            actor=user_brief(n.actor), created_at=n.created_at, read_at=n.read_at)
            for n in items
        ],
        unread_count=unread_count,
    )


@router.post("/read", response_model=UnreadCountOut)
def mark_read(payload: NotificationRead, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return UnreadCountOut(unread_count=notify.mark_read(db, ctx, timeutil.utcnow(), payload.ids, payload.all))
