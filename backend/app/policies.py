"""policies.py: every permission rule of spec §5 as a pure function.

Routes, services and bulk actions ask these; the UI mirrors them by reading
`role` from /api/me. Arguments only need `id`/`role` (user),
`assigned_to_id` (lead), `author_id`/`created_at` (activity) and
`assignee_id`/`created_by_id` (task), so the rules are unit-tested without
a database.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Mapping

ADMIN = "admin"
ACTIVITY_EDIT_WINDOW = timedelta(hours=24)


def _same(a: object, b: object) -> bool:
    return a is not None and b is not None and str(a) == str(b)


def is_admin(user: Any) -> bool:
    return getattr(user, "role", None) == ADMIN


def edit_denial(user: Any, lead: Any) -> str | None:
    """Why `user` may not edit fields, change the stage or log activity on
    `lead`: "claim_first" (unassigned), "not_owner" (someone else's), or None."""
    if is_admin(user):
        return None
    if lead.assigned_to_id is None:
        return "claim_first"
    if not _same(lead.assigned_to_id, user.id):
        return "not_owner"
    return None


def can_edit_lead(user: Any, lead: Any) -> bool:
    return edit_denial(user, lead) is None


def can_assign(user: Any, lead: Any, target_id: str | None) -> bool:
    """Admins assign to anyone or unassign (the target's validity is checked
    separately). Members claim an unassigned lead for themselves, or
    unassign a lead they own."""
    if is_admin(user):
        return True
    owner = lead.assigned_to_id
    if owner is None:
        return _same(target_id, user.id)
    if not _same(owner, user.id):
        return False
    return target_id is None or _same(target_id, user.id)


def can_archive(user: Any) -> bool:
    """Archive, restore and hard delete."""
    return is_admin(user)


def can_import(user: Any) -> bool:
    return is_admin(user)


def can_export(user: Any, settings: Mapping[str, Any]) -> bool:
    return is_admin(user) or bool(settings.get("members_can_export"))


def can_create_tag(user: Any) -> bool:
    """Anyone may add a tag; renaming, recolouring and deleting are admin-only."""
    return user is not None


def can_manage_tags(user: Any) -> bool:
    return is_admin(user)


def can_see_view(user: Any, view: Any) -> bool:
    """Shared views are visible to the workspace, personal ones to their owner."""
    return bool(view.shared) or _same(view.owner_id, user.id)


def can_share_view(user: Any) -> bool:
    return is_admin(user)


def can_edit_view(user: Any, view: Any) -> bool:
    """Admins edit shared views and their own; members only their personal ones."""
    if not can_see_view(user, view):
        return False
    if view.shared:
        return is_admin(user)
    return _same(view.owner_id, user.id)


def bulk_denial(user: Any, lead: Any, action: str, target_id: str | None = None) -> str | None:
    """Why `user` may not apply bulk `action` to `lead` (spec §5 Bulk), or None.
    assign: like a single assignment (members claim unassigned leads or
    unassign themselves); status and tags: like editing the lead; archive:
    admins only. Reasons: admin_only, not_owner, claim_first."""
    if action == "archive":
        return None if can_archive(user) else "admin_only"
    if action == "assign":
        if can_assign(user, lead, target_id):
            return None
        if target_id is not None and not _same(target_id, user.id):
            return "admin_only"
        return "not_owner"
    return edit_denial(user, lead)


def _aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def activity_denial(user: Any, note: Any, now: datetime) -> str | None:
    """Why `user` may not edit or delete activity `note`: "not_author",
    "edit_window_passed" (author after 24 h), or None. Admins: any time."""
    if is_admin(user):
        return None
    if not _same(note.author_id, user.id):
        return "not_author"
    if note.created_at is None or _aware(now) - _aware(note.created_at) > ACTIVITY_EDIT_WINDOW:
        return "edit_window_passed"
    return None


def can_edit_activity(user: Any, note: Any, now: datetime) -> bool:
    return activity_denial(user, note, now) is None


def can_create_task_for(user: Any, assignee_id: object) -> bool:
    """Admins create tasks for anyone; members only for themselves."""
    return is_admin(user) or _same(assignee_id, user.id)


def can_edit_task(user: Any, task: Any) -> bool:
    """Edit, complete, reopen, snooze or delete: admins any task; members
    the ones assigned to them or ones they created."""
    return is_admin(user) or _same(task.assignee_id, user.id) or _same(task.created_by_id, user.id)


def can_manage_team(user: Any) -> bool:
    """Team admin, workspace settings, form key and audit (spec §5)."""
    return is_admin(user)


def team_fields_visible(user: Any) -> bool:
    """Admins see email, last login and workload on the team list; members
    only name, role and active."""
    return is_admin(user)


def leaves_no_admin(target: Any, new_role: str | None, new_active: bool | None, other_active_admins: int) -> bool:
    """True when changing `target` (role and/or active) would leave the
    workspace without an active admin. `other_active_admins` counts the
    active admins besides `target`."""
    if other_active_admins > 0:
        return False
    was_admin = is_admin(target) and bool(getattr(target, "is_active", False))
    if not was_admin:
        return False
    role = new_role if new_role is not None else target.role
    active = new_active if new_active is not None else target.is_active
    return not (role == ADMIN and active)
