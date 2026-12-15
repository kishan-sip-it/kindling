"""scoping.py: every query on a tenant table goes through here (spec §4.1).

scoped() starts a SELECT limited to the caller's workspace; get_or_404()
loads one row by id inside that workspace. An id from another workspace is
indistinguishable from a missing one (404), so ids never leak across
workspaces. tests/test_scope_lint.py fails on direct tenant queries in
app/routers; services use these helpers too.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, TypeVar

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models import ActivityLog, AuditEvent, Lead, Note, Notification, SavedView, Tag, Task, User

if TYPE_CHECKING:
    from app.deps import Ctx

TENANT_MODELS: tuple[type, ...] = (User, Lead, Note, ActivityLog, AuditEvent, Task, Notification, Tag, SavedView)

M = TypeVar("M")

_NOT_FOUND_MESSAGES = {
    "lead_not_found": "This lead does not exist or was removed.",
    "user_not_found": "This person is not in your workspace.",
    "activity_not_found": "This entry does not exist or was deleted.",
    "task_not_found": "This task does not exist or was deleted.",
    "tag_not_found": "This tag does not exist or was deleted.",
    "view_not_found": "This saved view does not exist or was deleted.",
}


def _check_tenant(model: type) -> None:
    if model not in TENANT_MODELS:
        raise TypeError(f"{model.__name__} is not a tenant model")


def scoped(db: Session, model: type[M], ctx: "Ctx") -> Select[tuple[M]]:
    """SELECT model WHERE workspace_id = the caller's workspace."""
    _check_tenant(model)
    return select(model).where(model.workspace_id == ctx.workspace_id)


def get_or_404(db: Session, model: type[M], id: object, ctx: "Ctx", code: str) -> M:
    """One row of `model` in the caller's workspace, else AppError(404, code)."""
    _check_tenant(model)
    row = db.scalars(scoped(db, model, ctx).where(model.id == str(id))).one_or_none()
    if row is None:
        message = _NOT_FOUND_MESSAGES.get(code, "Not found.")
        raise AppError(404, code, message)
    return row
