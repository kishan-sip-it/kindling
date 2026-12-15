"""routers/views.py: saved Leads views (spec §4.2 views, §5). Personal views
for their owner; shared views for the workspace, editable by admins."""

from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import ViewCreate, ViewOut, ViewUpdate
from app.services import tag_service

router = APIRouter(prefix="/api/views", tags=["views"])


@router.get("", response_model=List[ViewOut])
def list_views(db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return [tag_service.view_out(ctx, v) for v in tag_service.list_views(db, ctx)]


@router.post("", response_model=ViewOut, status_code=status.HTTP_201_CREATED)
def create_view(payload: ViewCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return tag_service.view_out(ctx, tag_service.create_view(db, ctx, payload))


@router.patch("/{view_id}", response_model=ViewOut)
def update_view(view_id: UUID, payload: ViewUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return tag_service.view_out(ctx, tag_service.update_view(db, ctx, view_id, payload))


@router.delete("/{view_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_view(view_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    tag_service.delete_view(db, ctx, view_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
