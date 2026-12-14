"""routers/users.py: the team list and team admin in the caller's workspace
(spec §4.2 Team). Static paths come before /{user_id} paths."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx, require_admin
from app.schemas import (
    DeactivateOut,
    DeactivateRequest,
    InviteOut,
    OneTimePasswordOut,
    TeamUserOut,
    UserInvite,
    UserUpdate,
)
from app.services import user_service

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=List[Dict[str, Any]])
def list_users(db: Session = Depends(get_db), ctx: Ctx = Depends(get_ctx)):
    """Any signed-in user sees the team of their workspace (the 'assign to'
    dropdown needs it); fields depend on the role (spec §5)."""
    return user_service.list_users(db, ctx)


@router.post("", response_model=InviteOut, status_code=status.HTTP_201_CREATED)
def invite_user(payload: UserInvite, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    user, password = user_service.invite(db, ctx, payload.full_name, payload.email, payload.role.value)
    return InviteOut(user=user_service.team_row(db, ctx, user), one_time_password=password)


@router.patch("/{user_id}", response_model=TeamUserOut)
def update_user(user_id: UUID, payload: UserUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    role = payload.role.value if payload.role is not None else None
    user = user_service.update_user(db, ctx, user_id, full_name=payload.full_name, role=role)
    return user_service.team_row(db, ctx, user)


@router.post("/{user_id}/reset-password", response_model=OneTimePasswordOut)
def reset_password(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return OneTimePasswordOut(one_time_password=user_service.reset_password(db, ctx, user_id))


def _deactivate(db: Session, ctx: Ctx, user_id: UUID, reassign_to: Optional[UUID]) -> DeactivateOut:
    moved = user_service.deactivate(db, ctx, user_id, reassign_to)
    user = user_service.get_user(db, ctx, user_id)
    return DeactivateOut(user=user_service.team_row(db, ctx, user), **moved)


@router.post("/{user_id}/deactivate", response_model=DeactivateOut)
def deactivate_user(
    user_id: UUID,
    payload: Optional[DeactivateRequest] = None,
    db: Session = Depends(get_db),
    ctx: Ctx = Depends(require_admin),
):
    return _deactivate(db, ctx, user_id, payload.reassign_to if payload else None)


@router.post("/{user_id}/reactivate", response_model=TeamUserOut)
def reactivate_user(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return user_service.team_row(db, ctx, user_service.reactivate(db, ctx, user_id))


# v1 aliases (spec §4.2 Team): same behaviour, the person's row as the body.
@router.patch("/{user_id}/deactivate", response_model=TeamUserOut)
def deactivate_user_v1(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return _deactivate(db, ctx, user_id, None).user


@router.patch("/{user_id}/reactivate", response_model=TeamUserOut)
def reactivate_user_v1(user_id: UUID, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return reactivate_user(user_id, db, ctx)
