"""routers/workspace.py: the caller's workspace (spec §4.2 Team/workspace).
Everyone reads it; only admins change it or rotate the form key."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import Ctx, get_ctx, require_admin
from app.schemas import FormKeyOut, WorkspaceOut, WorkspaceUpdate
from app.services import workspace_service

router = APIRouter(prefix="/api/workspace", tags=["workspace"])


@router.get("", response_model=WorkspaceOut)
def get_workspace(ctx: Ctx = Depends(get_ctx)):
    return workspace_service.workspace_out(ctx)


@router.patch("", response_model=WorkspaceOut)
def update_workspace(payload: WorkspaceUpdate, db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    workspace_service.update(db, ctx, name=payload.name, settings=payload.settings)
    return workspace_service.workspace_out(ctx)


@router.post("/form-key/rotate", response_model=FormKeyOut)
def rotate_form_key(db: Session = Depends(get_db), ctx: Ctx = Depends(require_admin)):
    return FormKeyOut(public_form_key=workspace_service.rotate_form_key(db, ctx))
