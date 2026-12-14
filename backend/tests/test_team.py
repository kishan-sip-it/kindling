"""Team admin (spec §4.2 Team, §5): list by role, invites with one-time
passwords, roles, password reset, deactivation with reassignment, audit."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.models import ActivityLog, AuditEvent, Task, User
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace

MEMBER_KEYS = {"id", "full_name", "role", "is_active"}
ADMIN_KEYS = MEMBER_KEYS | {"email", "last_login_at", "open_leads", "overdue_tasks"}


def _team(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Asha Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    return ws, admin, riya, arjun


def _task(db, ws, assignee, creator, **kw):
    task = Task(workspace_id=ws.id, assignee_id=assignee.id, created_by_id=creator.id,
                title=kw.pop("title", "Follow up"), **kw)
    db.add(task)
    db.flush()
    return task


def _audit_count(db, ws) -> int:
    return db.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.workspace_id == ws.id))


def test_member_list_has_only_public_fields(db):
    ws, admin, riya, arjun = _team(db)
    r = client_for(riya).get("/api/users")
    assert r.status_code == 200
    items = r.json()
    assert len(items) == 3
    for item in items:
        assert set(item) == MEMBER_KEYS


def test_admin_list_has_counts(db):
    ws, admin, riya, arjun = _team(db)
    now = datetime.now(UTC)
    make_lead(db, ws, assigned_to_id=riya.id, status="new")
    make_lead(db, ws, assigned_to_id=riya.id, status="qualified")
    make_lead(db, ws, assigned_to_id=riya.id, status="won")
    _task(db, ws, riya, admin, due_at=now - timedelta(days=1))
    _task(db, ws, riya, admin, due_at=now + timedelta(days=1))
    _task(db, ws, riya, admin, due_at=now - timedelta(days=2), done_at=now)
    r = client_for(admin).get("/api/users")
    assert r.status_code == 200
    items = {item["id"]: item for item in r.json()}
    for item in items.values():
        assert set(item) == ADMIN_KEYS
    assert items[str(riya.id)]["open_leads"] == 2
    assert items[str(riya.id)]["overdue_tasks"] == 1
    assert items[str(arjun.id)]["open_leads"] == 0


def test_invite_returns_one_time_password_that_logs_in(db, client):
    ws, admin, *_ = _team(db)
    r = client_for(admin).post("/api/users", json={"full_name": "Neha Rao", "email": " Neha@Example.com ",
                                                    "role": "member"})
    assert r.status_code == 201, r.text
    body = r.json()
    otp = body["one_time_password"]
    assert len(otp) == 16
    assert body["user"]["email"] == "neha@example.com" and body["user"]["role"] == "member"
    user = db.get(User, body["user"]["id"])
    assert user.must_change_password is True and user.workspace_id == ws.id

    login = client.post("/api/auth/login", json={"email": "neha@example.com", "password": otp})
    assert login.status_code == 200, login.text
    assert login.json()["user"]["must_change_password"] is True


def test_invite_duplicate_email_any_case_is_409(db):
    ws, admin, riya, _ = _team(db)
    r = client_for(admin).post("/api/users", json={"full_name": "Copy", "email": riya.email.upper(),
                                                    "role": "member"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "email_taken"
    # Also across workspaces: login is by email.
    other = make_user(db, make_workspace(db, slug="w2"), email="elsewhere@example.com")
    r = client_for(admin).post("/api/users", json={"full_name": "X", "email": "ELSEWHERE@example.com"})
    assert r.status_code == 409 and r.json()["error"]["field"] == "email"
    assert other.email == "elsewhere@example.com"


def test_invite_in_demo_workspace_hides_the_typed_address(db):
    ws = make_workspace(db, slug="demo-x", is_demo=True)
    admin = make_user(db, ws, role="admin")
    r = client_for(admin).post("/api/users", json={"full_name": "CEO", "email": "ceo@realco.com"})
    assert r.status_code == 201, r.text
    user = db.get(User, r.json()["user"]["id"])
    assert user.email.startswith("demo-") and user.email.endswith("@sandbox.invalid")
    assert len(user.email) == len("demo-") + 12 + len("@sandbox.invalid")
    assert user.password_login_enabled is False


def test_member_cannot_use_team_admin(db):
    ws, admin, riya, arjun = _team(db)
    c = client_for(riya)
    assert c.post("/api/users", json={"full_name": "X", "email": "x@example.com"}).status_code == 403
    assert c.patch(f"/api/users/{arjun.id}", json={"role": "admin"}).status_code == 403
    assert c.post(f"/api/users/{arjun.id}/reset-password").status_code == 403
    assert c.post(f"/api/users/{arjun.id}/deactivate", json={}).status_code == 403
    assert c.post(f"/api/users/{arjun.id}/reactivate").status_code == 403
    assert c.get("/api/audit").status_code == 403


def test_update_name_and_role(db):
    ws, admin, riya, _ = _team(db)
    r = client_for(admin).patch(f"/api/users/{riya.id}", json={"full_name": " Riya S ", "role": "admin"})
    assert r.status_code == 200, r.text
    assert r.json()["full_name"] == "Riya S" and r.json()["role"] == "admin"
    assert client_for(admin).patch(f"/api/users/{riya.id}", json={"full_name": "  "}).status_code == 422


def test_demoting_the_last_admin_is_409(db):
    ws, admin, riya, _ = _team(db)
    r = client_for(admin).patch(f"/api/users/{admin.id}", json={"role": "member"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "last_admin"
    db.refresh(admin)
    assert admin.role == "admin"
    # With a second active admin it works.
    client_for(admin).patch(f"/api/users/{riya.id}", json={"role": "admin"})
    r = client_for(admin).patch(f"/api/users/{admin.id}", json={"role": "member"})
    assert r.status_code == 200 and r.json()["role"] == "member"


def test_inactive_admin_does_not_count_as_the_remaining_admin(db):
    ws, admin, *_ = _team(db)
    make_user(db, ws, role="admin", is_active=False)
    r = client_for(admin).patch(f"/api/users/{admin.id}", json={"role": "member"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "last_admin"


def test_deactivate_self_is_400(db):
    ws, admin, *_ = _team(db)
    r = client_for(admin).post(f"/api/users/{admin.id}/deactivate", json={})
    assert r.status_code == 400 and r.json()["error"]["code"] == "cannot_deactivate_self"


def test_deactivate_with_reassignment(db):
    ws, admin, riya, arjun = _team(db)
    riya_client = client_for(riya)
    assert riya_client.get("/api/me").status_code == 200
    open_leads = [make_lead(db, ws, assigned_to_id=riya.id, status=s) for s in ("new", "contacted", "qualified")]
    won = make_lead(db, ws, assigned_to_id=riya.id, status="won")
    lost = make_lead(db, ws, assigned_to_id=riya.id, status="lost", lost_reason="No budget")
    open_tasks = [_task(db, ws, riya, admin), _task(db, ws, riya, riya, lead_id=open_leads[0].id)]
    done = _task(db, ws, riya, admin, done_at=datetime.now(UTC))
    version = riya.token_version
    before = _audit_count(db, ws)

    r = client_for(admin).post(f"/api/users/{riya.id}/deactivate", json={"reassign_to": str(arjun.id)})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["reassigned_leads"] == 3 and body["reassigned_tasks"] == 2
    assert body["user"]["is_active"] is False

    for row in (*open_leads, won, lost, *open_tasks, done, riya):
        db.refresh(row)
    assert all(lead.assigned_to_id == arjun.id for lead in open_leads)
    assert won.assigned_to_id == riya.id and lost.assigned_to_id == riya.id
    assert all(task.assignee_id == arjun.id for task in open_tasks)
    assert done.assignee_id == riya.id
    assert riya.is_active is False and riya.token_version == version + 1
    # Each moved lead gets an `assigned` timeline entry.
    logged = db.scalars(select(ActivityLog).where(ActivityLog.lead_id == open_leads[0].id,
                                                  ActivityLog.action == "assigned")).all()
    assert len(logged) == 1 and logged[0].meta["to_id"] == str(arjun.id)
    assert _audit_count(db, ws) == before + 1

    r = riya_client.get("/api/me")
    assert r.status_code == 401


def test_deactivate_rejects_bad_reassign_target(db):
    ws, admin, riya, arjun = _team(db)
    inactive = make_user(db, ws, is_active=False)
    foreign = make_user(db, make_workspace(db, slug="w2"))
    c = client_for(admin)
    for target in (riya.id, inactive.id, foreign.id):
        r = c.post(f"/api/users/{riya.id}/deactivate", json={"reassign_to": str(target)})
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_assignee"
    db.refresh(riya)
    assert riya.is_active is True


def test_deactivate_without_reassignment_keeps_ownership(db):
    ws, admin, riya, _ = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    r = client_for(admin).post(f"/api/users/{riya.id}/deactivate", json={})
    assert r.status_code == 200
    assert r.json()["reassigned_leads"] == 0 and r.json()["reassigned_tasks"] == 0
    db.refresh(lead)
    assert lead.assigned_to_id == riya.id


def test_reactivate(db, client):
    ws, admin, riya, _ = _team(db)
    c = client_for(admin)
    c.post(f"/api/users/{riya.id}/deactivate", json={})
    r = c.post(f"/api/users/{riya.id}/reactivate")
    assert r.status_code == 200 and r.json()["is_active"] is True


def test_reset_password_gives_new_one_time_password_and_ends_sessions(db, client):
    ws, admin, riya, _ = _team(db)
    riya_client = client_for(riya)
    assert riya_client.get("/api/me").status_code == 200
    r = client_for(admin).post(f"/api/users/{riya.id}/reset-password")
    assert r.status_code == 200, r.text
    otp = r.json()["one_time_password"]
    assert len(otp) == 16
    assert riya_client.get("/api/me").status_code == 401
    db.refresh(riya)
    assert riya.must_change_password is True
    login = client.post("/api/auth/login", json={"email": riya.email, "password": otp})
    assert login.status_code == 200


def test_each_admin_action_writes_one_audit_row(db):
    ws, admin, riya, arjun = _team(db)
    c = client_for(admin)
    actions = [
        (lambda: c.post("/api/users", json={"full_name": "New", "email": "new-person@example.com"}),
         "user_invited"),
        (lambda: c.patch(f"/api/users/{riya.id}", json={"role": "admin"}), "user_updated"),
        (lambda: c.post(f"/api/users/{riya.id}/reset-password"), "password_reset"),
        (lambda: c.post(f"/api/users/{riya.id}/deactivate", json={}), "user_deactivated"),
        (lambda: c.post(f"/api/users/{riya.id}/reactivate"), "user_reactivated"),
        (lambda: c.patch(f"/api/users/{arjun.id}/deactivate"), "user_deactivated"),
    ]
    for call, action in actions:
        before = _audit_count(db, ws)
        r = call()
        assert r.status_code in (200, 201), r.text
        assert _audit_count(db, ws) == before + 1, action
        latest = db.scalars(select(AuditEvent).where(AuditEvent.workspace_id == ws.id)
                            .order_by(AuditEvent.created_at.desc(), AuditEvent.id)).all()
        assert action in {e.action for e in latest}
        assert all(e.actor_id == admin.id for e in latest)

    r = c.get("/api/audit")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 6 and len(body["items"]) == 6
    item = body["items"][0]
    assert {"id", "action", "actor", "target", "meta", "created_at"} <= set(item)
    assert item["actor"]["full_name"] == "Asha Admin"


def test_audit_is_scoped_to_the_workspace(db):
    ws, admin, riya, _ = _team(db)
    other_ws = make_workspace(db, slug="w2")
    other_admin = make_user(db, other_ws, role="admin")
    client_for(admin).post(f"/api/users/{riya.id}/reset-password")
    assert client_for(other_admin).get("/api/audit").json()["total"] == 0


def test_v1_patch_deactivate_still_works(db):
    ws, admin, riya, _ = _team(db)
    r = client_for(admin).patch(f"/api/users/{riya.id}/deactivate")
    assert r.status_code == 200 and r.json()["is_active"] is False
    r = client_for(admin).patch(f"/api/users/{riya.id}/reactivate")
    assert r.status_code == 200 and r.json()["is_active"] is True


def test_cannot_touch_users_of_other_workspaces(db):
    ws, admin, *_ = _team(db)
    foreign = make_user(db, make_workspace(db, slug="w2"))
    c = client_for(admin)
    assert c.patch(f"/api/users/{foreign.id}", json={"full_name": "X"}).status_code == 404
    assert c.post(f"/api/users/{foreign.id}/reset-password").status_code == 404
    assert c.post(f"/api/users/{foreign.id}/deactivate", json={}).status_code == 404
    assert c.post(f"/api/users/{foreign.id}/reactivate").status_code == 404
