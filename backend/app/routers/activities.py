"""routers/activities.py: a lead's timeline and its human activities
(spec §4.2 Timeline and activities). Rules live in services/activity_service.py
and services/timeline.py."""

from datetime import datetime
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import ActivityCreate, ActivityUpdate, NoteCreate, NoteOut, TimelineOut
from app.services import activity_service, lead_service, timeline

router = APIRouter(prefix="/api", tags=["activities"])


@router.get("/leads/{lead_id}/timeline", response_model=TimelineOut)
def get_timeline(
    lead_id: UUID,
    before: Optional[datetime] = None,
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(get_ctx),
):
    items, next_before = timeline.get_timeline(db, ctx, lead_id, before, limit)
    return TimelineOut(items=items, next_before=next_before)


@router.post("/leads/{lead_id}/activities", status_code=status.HTTP_201_CREATED)
def add_activity(lead_id: UUID, payload: ActivityCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return timeline.activity_item(activity_service.add_activity(db, ctx, lead_id, payload))


@router.post("/leads/{lead_id}/notes", response_model=NoteOut, status_code=status.HTTP_201_CREATED)
def add_note(lead_id: UUID, payload: NoteCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """v1 alias of POST /activities with kind=note."""
    note = lead_service.add_note(db, ctx, lead_id, payload.content)
    return NoteOut(id=note.id, content=note.content, author_id=note.author_id,
                   author_name=ctx.user.full_name, created_at=note.created_at)


@router.patch("/activities/{activity_id}")
def update_activity(
    activity_id: UUID, payload: ActivityUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)
):
    return timeline.activity_item(activity_service.update_activity(db, ctx, activity_id, payload))


@router.delete("/activities/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(activity_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    activity_service.delete_activity(db, ctx, activity_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
