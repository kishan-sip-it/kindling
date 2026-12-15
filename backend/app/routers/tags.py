"""routers/tags.py: workspace tags (spec §4.2 tags, §5). Anyone lists and
creates; admins rename, recolour and delete (the service enforces it)."""

from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx
from app.schemas import TagCreate, TagOut, TagUpdate
from app.services import tag_service

router = APIRouter(prefix="/api/tags", tags=["tags"])


def _out(tag, lead_count: int = 0) -> TagOut:
    return TagOut(id=tag.id, name=tag.name, color=tag.color, lead_count=lead_count)


def _with_count(db: Session, ctx: Ctx, tag) -> TagOut:
    counts = {str(t["id"]): t["lead_count"] for t in tag_service.list_tags(db, ctx)}
    return _out(tag, counts.get(str(tag.id), 0))


@router.get("", response_model=List[TagOut])
def list_tags(db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return tag_service.list_tags(db, ctx)


@router.post("", response_model=TagOut, status_code=status.HTTP_201_CREATED)
def create_tag(payload: TagCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _out(tag_service.create_tag(db, ctx, payload))


@router.patch("/{tag_id}", response_model=TagOut)
def update_tag(tag_id: UUID, payload: TagUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    return _with_count(db, ctx, tag_service.update_tag(db, ctx, tag_id, payload))


@router.delete("/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tag(tag_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    tag_service.delete_tag(db, ctx, tag_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
