"""routers/users.py: admin manages accounts in their own workspace."""

from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx, require_admin
from app.schemas import UserCreate, UserOut
from app.services import user_service

router = APIRouter(prefix="/api/users", tags=["users"])


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user_endpoint(payload: UserCreate, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return user_service.create_user(db, ctx, payload)


@router.get("", response_model=List[UserOut])
def list_users(db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """Any signed-in user can see the team list of their workspace (the
    'assign to' dropdown needs it)."""
    return user_service.list_users(db, ctx)


@router.patch("/{user_id}/deactivate", response_model=UserOut)
def deactivate_user_endpoint(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return user_service.set_user_active(db, ctx, user_id, active=False)


@router.patch("/{user_id}/reactivate", response_model=UserOut)
def reactivate_user_endpoint(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return user_service.set_user_active(db, ctx, user_id, active=True)
