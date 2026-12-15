"""services/bulk.py: one action on up to 200 leads (spec §4.2 POST /api/leads/bulk, §5).

apply() runs in one transaction: every change and its activity row commit
together, once, or (on any error) not at all. Each lead is checked on its
own (policies.bulk_denial), so a member's selection may be partly applied;
the rest comes back in `skipped` with a reason:
  not_found    not a lead of the caller's workspace (ids never leak)
  unchanged    already in the requested state
  admin_only   archive by a member, or a member assigning to someone else
  not_owner    someone else's lead (members)
  claim_first  an unassigned lead (members change stage and tags of their own)
  invalid_assignee  (restore) the old owner is no longer an active member

`previous` holds every updated lead's owner and stage before the change.
Undo sends action "restore" with payload {items: previous}: each lead goes
back to its own old stage and owner, under the same per-lead policy and
with the same activity rows as a normal move.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Optional

from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app import policies, timeutil
from app.errors import AppError
from app.models import Lead, Tag, User
from app.schemas.bulk import (
    MAX_BULK_IDS,
    AssignPayload,
    PreviousState,
    RestorePayload,
    StatusPayload,
    TagPayload,
)
from app.scoping import get_or_404, scoped
from app.services import lead_service
from app.services.activity_service import log_activity

if TYPE_CHECKING:
    from app.deps import Ctx

ACTIONS = ("assign", "status", "tag_add", "tag_remove", "archive", "restore")
_PAYLOADS: dict[str, type[BaseModel]] = {
    "assign": AssignPayload,
    "status": StatusPayload,
    "tag_add": TagPayload,
    "tag_remove": TagPayload,
    "restore": RestorePayload,
}


def _parse(action: str, payload: dict[str, Any]) -> Optional[BaseModel]:
    model = _PAYLOADS.get(action)
    if model is None:
        return None
    try:
        return model.model_validate(payload or {})
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(["payload", *(str(p) for p in first["loc"])])
        raise AppError(422, "validation_error", first["msg"], field) from None


def _previous(lead: Lead) -> dict[str, Any]:
    return {"id": str(lead.id), "assignee_id": str(lead.assigned_to_id) if lead.assigned_to_id else None,
            "status": lead.status, "lost_reason": lead.lost_reason}


def _load(db: Session, ctx: "Ctx", ids: list[str]) -> dict[str, Lead]:
    if not ids:
        return {}
    return {str(lead.id): lead for lead in db.scalars(scoped(db, Lead, ctx).where(Lead.id.in_(ids)))}


def _dedupe(ids: list[Any]) -> list[str]:
    seen: dict[str, None] = {}
    for i in ids:
        seen.setdefault(str(i), None)
    return list(seen)


def apply(db: Session, ctx: "Ctx", ids: list[str], action: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Apply `action` to the leads `ids`; see the module docstring. Returns
    {updated, skipped: [{id, reason}], previous: [{id, assignee_id, status, lost_reason}]}."""
    if action not in ACTIONS:
        raise AppError(422, "validation_error", "Unknown bulk action.", "action")
    parsed = _parse(action, payload)
    if action == "restore":
        assert isinstance(parsed, RestorePayload)
        items = {str(item.id): item for item in parsed.items}
        ids = list(items)
    else:
        items = {}
        ids = _dedupe(ids)
    if len(ids) > MAX_BULK_IDS:
        raise AppError(422, "validation_error", f"Select at most {MAX_BULK_IDS} leads.", "ids")

    # Request-level checks first: a bad assignee, stage or tag fails the whole call.
    target: Optional[User] = None
    tag: Optional[Tag] = None
    if isinstance(parsed, AssignPayload) and parsed.assignee_id is not None:
        target = lead_service.active_member(db, ctx, parsed.assignee_id, "payload.assignee_id")
    if isinstance(parsed, StatusPayload) and parsed.status.value == "lost" and not (parsed.lost_reason or "").strip():
        raise AppError(422, "lost_reason_required", "Pick a reason before marking these leads as lost.",
                       "payload.lost_reason")
    if isinstance(parsed, TagPayload):
        tag = get_or_404(db, Tag, parsed.tag_id, ctx, "tag_not_found")

    try:
        result = _run(db, ctx, ids, action, parsed, items, target, tag)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return result


def _run(
    db: Session, ctx: "Ctx", ids: list[str], action: str, parsed: Optional[BaseModel],
    items: dict[str, PreviousState], target: Optional[User], tag: Optional[Tag],
) -> dict[str, Any]:
    now = timeutil.utcnow()
    leads = _load(db, ctx, ids)
    restore_targets = _restore_targets(db, ctx, items) if action == "restore" else {}
    updated = 0
    skipped: list[dict[str, str]] = []
    previous: list[dict[str, Any]] = []

    for lead_id in ids:
        lead = leads.get(lead_id)
        if lead is None:
            skipped.append({"id": lead_id, "reason": "not_found"})
            continue
        before = _previous(lead)
        if action == "restore":
            reason = _restore_one(db, ctx, lead, items[lead_id], restore_targets, now)
        else:
            reason = _apply_one(db, ctx, lead, action, parsed, target, tag, now)
        if reason:
            skipped.append({"id": lead_id, "reason": reason})
        else:
            updated += 1
            previous.append(before)
    return {"updated": updated, "skipped": skipped, "previous": previous}


def _apply_one(
    db: Session, ctx: "Ctx", lead: Lead, action: str, parsed: Optional[BaseModel],
    target: Optional[User], tag: Optional[Tag], now,
) -> Optional[str]:
    """Change one lead; returns a skip reason, or None when it changed."""
    target_id = str(target.id) if target else None
    if action == "assign" and (str(lead.assigned_to_id) if lead.assigned_to_id else None) == target_id:
        return "unchanged"
    denial = policies.bulk_denial(ctx.user, lead, action, target_id)
    if denial:
        return denial

    if action == "assign":
        lead_service.apply_assign(db, ctx, lead, target, now)
        return None
    if action == "status":
        assert isinstance(parsed, StatusPayload)
        changed = lead_service.apply_status(db, ctx, lead, parsed.status.value, parsed.lost_reason, now)
        return None if changed else "unchanged"
    if action == "archive":
        if lead.archived_at is not None:
            return "unchanged"
        lead.archived_at = now
        log_activity(db, lead=lead, action="archived", actor_id=ctx.user.id)
        return None
    assert tag is not None
    return _change_tag(db, ctx, lead, tag, add=action == "tag_add", now=now)


def _change_tag(db: Session, ctx: "Ctx", lead: Lead, tag: Tag, *, add: bool, now) -> Optional[str]:
    names_before = [t.name for t in lead.tags]
    has = any(str(t.id) == str(tag.id) for t in lead.tags)
    if has == add:
        return "unchanged"
    if add:
        lead.tags.append(tag)
    else:
        lead.tags.remove(tag)
    lead.updated_at = now
    names_after = sorted([t.name for t in lead.tags], key=str.lower)
    log_activity(db, lead=lead, action="updated", actor_id=ctx.user.id,
                 meta={"changes": {"tags": [names_before, names_after]}})
    return None


def _restore_targets(db: Session, ctx: "Ctx", items: dict[str, PreviousState]) -> dict[str, User]:
    """The people Undo gives leads back to, in one query (inactive or foreign ids are absent)."""
    wanted = {str(i.assignee_id) for i in items.values() if i.assignee_id is not None}
    if not wanted:
        return {}
    return {str(u.id): u for u in db.scalars(scoped(db, User, ctx).where(User.id.in_(wanted), User.is_active))}


def _restore_one(
    db: Session, ctx: "Ctx", lead: Lead, item: PreviousState, targets: dict[str, User], now,
) -> Optional[str]:
    """Put one lead back to its own previous stage, then owner (the stage
    first, while a member still owns the lead)."""
    old_owner = str(item.assignee_id) if item.assignee_id else None
    owner = targets.get(old_owner) if old_owner else None
    if old_owner and owner is None:
        return "invalid_assignee"
    stage_changes = lead.status != item.status.value
    owner_changes = (str(lead.assigned_to_id) if lead.assigned_to_id else None) != old_owner
    if not stage_changes and not owner_changes:
        return "unchanged"
    if stage_changes:
        denial = policies.bulk_denial(ctx.user, lead, "status")
        if denial:
            return denial
    if owner_changes:
        denial = policies.bulk_denial(ctx.user, lead, "assign", old_owner)
        if denial:
            return denial
    if stage_changes:
        lead_service.apply_status(db, ctx, lead, item.status.value, item.lost_reason, now, require_reason=False)
    if owner_changes:
        lead_service.apply_assign(db, ctx, lead, owner, now)
    return None
