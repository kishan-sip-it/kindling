"""Permission matrix of spec §5 for leads, activities and tasks, plus text helpers.
Pure functions, no database."""

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app import policies
from app.services.text import escape_like, normalize_email, phone_digits

pytestmark = pytest.mark.unit

ADMIN = SimpleNamespace(id=uuid.uuid4(), role="admin")
MEMBER = SimpleNamespace(id=uuid.uuid4(), role="member")
OTHER = SimpleNamespace(id=uuid.uuid4(), role="member")


def lead(owner):
    return SimpleNamespace(id=uuid.uuid4(), assigned_to_id=owner.id if owner else None)


@pytest.mark.parametrize(
    ("user", "owner", "allowed", "denial"),
    [
        (ADMIN, None, True, None),
        (ADMIN, MEMBER, True, None),
        (ADMIN, ADMIN, True, None),
        (MEMBER, MEMBER, True, None),
        (MEMBER, None, False, "claim_first"),
        (MEMBER, OTHER, False, "not_owner"),
    ],
)
def test_edit_lead_matrix(user, owner, allowed, denial):
    target = lead(owner)
    assert policies.can_edit_lead(user, target) is allowed
    assert policies.edit_denial(user, target) == denial


def test_edit_lead_compares_ids_as_text():
    target = SimpleNamespace(assigned_to_id=str(MEMBER.id))
    assert policies.can_edit_lead(MEMBER, target) is True


@pytest.mark.parametrize(
    ("user", "owner", "target", "allowed"),
    [
        (ADMIN, None, OTHER, True),
        (ADMIN, MEMBER, OTHER, True),
        (ADMIN, MEMBER, None, True),
        (MEMBER, None, MEMBER, True),     # claim an unassigned lead
        (MEMBER, None, OTHER, False),     # cannot hand an unassigned lead to someone else
        (MEMBER, OTHER, MEMBER, False),   # cannot take someone else's lead
        (MEMBER, OTHER, OTHER, False),
        (MEMBER, OTHER, None, False),     # cannot unassign someone else
        (MEMBER, MEMBER, None, True),     # unassign themselves
        (MEMBER, MEMBER, OTHER, False),   # cannot pass their lead on
        (MEMBER, MEMBER, MEMBER, True),   # no-op
    ],
)
def test_assign_matrix(user, owner, target, allowed):
    target_id = str(target.id) if target else None
    assert policies.can_assign(user, lead(owner), target_id) is allowed


def test_archive_and_import_are_admin_only():
    assert policies.can_archive(ADMIN) is True
    assert policies.can_archive(MEMBER) is False
    assert policies.can_import(ADMIN) is True
    assert policies.can_import(MEMBER) is False


@pytest.mark.parametrize(
    ("user", "members_can_export", "allowed"),
    [(ADMIN, False, True), (ADMIN, True, True), (MEMBER, False, False), (MEMBER, True, True)],
)
def test_export(user, members_can_export, allowed):
    assert policies.can_export(user, {"members_can_export": members_can_export}) is allowed


NOW = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)


def note(author, age):
    return SimpleNamespace(author_id=author.id, created_at=NOW - age)


@pytest.mark.parametrize(
    ("user", "author", "age", "allowed"),
    [
        (MEMBER, MEMBER, timedelta(hours=23), True),
        (MEMBER, MEMBER, timedelta(hours=25), False),
        (MEMBER, OTHER, timedelta(hours=1), False),
        (ADMIN, MEMBER, timedelta(days=30), True),
        (ADMIN, ADMIN, timedelta(days=30), True),
    ],
)
def test_edit_activity_matrix(user, author, age, allowed):
    assert policies.can_edit_activity(user, note(author, age), NOW) is allowed


def test_activity_denial_codes():
    assert policies.activity_denial(MEMBER, note(MEMBER, timedelta(hours=25)), NOW) == "edit_window_passed"
    assert policies.activity_denial(MEMBER, note(OTHER, timedelta(hours=1)), NOW) == "not_author"
    assert policies.activity_denial(MEMBER, note(MEMBER, timedelta(hours=1)), NOW) is None


def test_edit_activity_naive_created_at_is_utc():
    old = SimpleNamespace(author_id=MEMBER.id, created_at=(NOW - timedelta(hours=2)).replace(tzinfo=None))
    assert policies.can_edit_activity(MEMBER, old, NOW) is True


def test_text_helpers():
    assert escape_like("50%_a\\b") == "50\\%\\_a\\\\b"
    assert phone_digits("+91 98765-43210") == "919876543210"
    assert phone_digits(None) == ""
    assert normalize_email("  Priya@Example.COM ") == "priya@example.com"


def task(assignee, creator):
    return SimpleNamespace(assignee_id=assignee.id, created_by_id=creator.id)


@pytest.mark.parametrize(
    ("user", "assignee", "creator", "allowed"),
    [
        (ADMIN, MEMBER, MEMBER, True),
        (ADMIN, OTHER, ADMIN, True),
        (MEMBER, MEMBER, ADMIN, True),   # assigned to them
        (MEMBER, OTHER, MEMBER, True),   # they created it (an admin reassigned it)
        (MEMBER, OTHER, ADMIN, False),
        (MEMBER, OTHER, OTHER, False),
    ],
)
def test_edit_task_matrix(user, assignee, creator, allowed):
    assert policies.can_edit_task(user, task(assignee, creator)) is allowed


def test_create_task_for():
    assert policies.can_create_task_for(ADMIN, OTHER.id) is True
    assert policies.can_create_task_for(MEMBER, MEMBER.id) is True
    assert policies.can_create_task_for(MEMBER, str(MEMBER.id)) is True
    assert policies.can_create_task_for(MEMBER, OTHER.id) is False


def _person(role, active=True):
    return SimpleNamespace(id=uuid.uuid4(), role=role, is_active=active)


@pytest.mark.parametrize(
    ("target", "new_role", "new_active", "others", "blocked"),
    [
        (_person("admin"), "member", None, 0, True),
        (_person("admin"), None, False, 0, True),
        (_person("admin"), "member", None, 1, False),
        (_person("admin"), "admin", None, 0, False),
        (_person("admin"), None, None, 0, False),
        (_person("member"), "member", False, 0, False),
        (_person("admin", active=False), "member", None, 0, False),
    ],
)
def test_leaves_no_admin(target, new_role, new_active, others, blocked):
    assert policies.leaves_no_admin(target, new_role, new_active, others) is blocked


def test_team_management_is_admin_only():
    assert policies.can_manage_team(ADMIN) and not policies.can_manage_team(MEMBER)
    assert policies.team_fields_visible(ADMIN) and not policies.team_fields_visible(MEMBER)
