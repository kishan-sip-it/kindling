"""services/workspace_service.py: workspace name, settings and public form
key (spec §4.2 Team/workspace). Admin changes write an audit event in the
same commit. `is_demo`, `slug` and `expires_at` are never writable here."""

from __future__ import annotations

import secrets
from datetime import datetime
from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import policies, timeutil
from app.errors import AppError
from app.models import MAIN_WORKSPACE_ID, Workspace
from app.services import audit
from app.workspace_settings import read_settings, validate_patch

if TYPE_CHECKING:
    from app.deps import Ctx

FORM_KEY_LENGTH = 22
# Reserved key of the main workspace's form (/contact); real keys are 22
# random characters, so it cannot collide (spec §4.2 Public).
MAIN_FORM_KEY = "main"


def new_form_key() -> str:
    """22 URL-safe random characters (128 bits), never the reserved key `main`."""
    return secrets.token_urlsafe(16)[:FORM_KEY_LENGTH]


def by_form_key(db: Session, form_key: str, now: datetime) -> Optional[Workspace]:
    """The workspace whose public form this key opens, or None. `main` is
    the main workspace; an expired sandbox has no form any more."""
    # Unscoped lookup by design (spec §4.1): the public form has no session,
    # the form key is what selects the workspace.
    if form_key == MAIN_FORM_KEY:
        ws = db.get(Workspace, MAIN_WORKSPACE_ID)
    else:
        ws = db.scalars(select(Workspace).where(Workspace.public_form_key == form_key)).one_or_none()
    if ws is None or (ws.expires_at is not None and timeutil.aware(ws.expires_at) <= now):
        return None
    return ws


def workspace_out(ctx: "Ctx") -> dict[str, Any]:
    ws = ctx.workspace
    return {
        "id": str(ws.id),
        "name": ws.name,
        "slug": ws.slug,
        "is_demo": bool(ws.is_demo),
        "expires_at": ws.expires_at,
        "settings": read_settings(ws),
        # The key manages the public form, an admin concern (spec §5).
        "public_form_key": ws.public_form_key if policies.can_manage_team(ctx.user) else None,
        "created_at": ws.created_at,
    }


def _require_admin(ctx: "Ctx") -> None:
    if not policies.can_manage_team(ctx.user):
        raise AppError(403, "admin_only", "Only an admin can do this.")


def update(db: Session, ctx: "Ctx", name: Optional[str] = None, settings: Optional[dict[str, Any]] = None) -> Workspace:
    """Rename and/or merge validated settings keys (422 invalid_setting with
    the key as `field` on the first bad one; nothing is saved then)."""
    _require_admin(ctx)
    ws = ctx.workspace
    changes: dict[str, Any] = {}
    if name is not None:
        cleaned = name.strip()
        if not cleaned:
            raise AppError(422, "name_required", "Enter a workspace name.", "name")
        if cleaned != ws.name:
            changes["name"] = [ws.name, cleaned]
    patch = validate_patch(settings) if settings is not None else {}
    current = read_settings(ws)
    changed_settings = {k: [current[k], v] for k, v in patch.items() if current[k] != v}
    if not changes and not changed_settings:
        return ws
    if "name" in changes:
        ws.name = changes["name"][1]
    if changed_settings:
        stored = dict(ws.settings or {})
        stored.update({k: v[1] for k, v in changed_settings.items()})
        ws.settings = stored  # a new dict, so SQLAlchemy sees the jsonb change
        changes["settings"] = changed_settings
    audit.record(db, ctx, "workspace_updated", None, {"changes": changes})
    db.commit()
    db.refresh(ws)
    return ws


def rotate_form_key(db: Session, ctx: "Ctx") -> str:
    """A new public form key; the old one stops working at once. Not in a
    demo sandbox (spec §6.3)."""
    _require_admin(ctx)
    ws = ctx.workspace
    if ws.is_demo:
        raise AppError(403, "demo_not_allowed", "The demo workspace keeps its form link. Rotating it is off here.")
    ws.public_form_key = new_form_key()
    audit.record(db, ctx, "form_key_rotated")
    db.commit()
    db.refresh(ws)
    return ws.public_form_key
