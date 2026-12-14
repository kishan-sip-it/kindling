"""Auth rule tests — the assignment explicitly requires tests covering auth rules.

Ported to v2 cookie sessions (spec §6.2.2); every assertion keeps its v1 meaning."""


def test_login_succeeds_with_correct_credentials(client, admin_user):
    resp = client.post("/api/auth/login", json={"email": "admin@test.com", "password": "password123"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["role"] == "admin"
    assert "kindling_session" in resp.cookies


def test_login_fails_with_wrong_password(client, admin_user):
    resp = client.post("/api/auth/login", json={"email": "admin@test.com", "password": "wrong-password"})
    assert resp.status_code == 401


def test_login_fails_for_unknown_email(client):
    resp = client.post("/api/auth/login", json={"email": "nobody@test.com", "password": "whatever"})
    assert resp.status_code == 401


def test_protected_endpoint_rejects_missing_token(client):
    resp = client.get("/api/leads")
    assert resp.status_code == 401


def test_protected_endpoint_rejects_garbage_token(client):
    client.cookies.set("kindling_session", "not-a-real-token")
    resp = client.get("/api/leads")
    assert resp.status_code == 401


def test_member_cannot_create_users(client, member_client):
    """Only admins may create new user accounts — server-side enforced."""
    resp = member_client.post(
        "/api/users",
        json={"email": "new@test.com", "full_name": "New Person", "password": "password123", "role": "member"},
    )
    assert resp.status_code == 403


def test_admin_can_create_users(client, admin_client):
    resp = admin_client.post(
        "/api/users",
        json={"email": "new@test.com", "full_name": "New Person", "role": "member"},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["user"]["email"] == "new@test.com"
    # v2: the admin gets a one-time password instead of choosing one (spec §4.2 Team).
    assert len(body["one_time_password"]) == 16


def test_deactivated_user_cannot_log_in(client, admin_client, member_client, member_user):
    deactivate = admin_client.patch(f"/api/users/{member_user.id}/deactivate")
    assert deactivate.status_code == 200
    assert deactivate.json()["is_active"] is False

    login = client.post("/api/auth/login", json={"email": "member@test.com", "password": "password123"})
    assert login.status_code == 403
    body = login.json()
    assert body["error"]["code"] == "account_deactivated"
    assert "deactivated" in body["error"]["message"].lower()


def test_deactivated_users_existing_token_is_rejected_immediately(client, admin_client, member_client, member_user):
    """A deactivation should take effect on the next request, not just the
    next login — otherwise a still-valid token keeps working for up to
    12 hours after being deactivated."""
    admin_client.patch(f"/api/users/{member_user.id}/deactivate")

    resp = member_client.get("/api/leads")
    # v2: deactivation also raises token_version, so the old cookie is
    # rejected as an ended session (401) before the active check (spec §4.2 Team).
    assert resp.status_code == 401


def test_admin_cannot_deactivate_themselves(client, admin_client, admin_user):
    resp = admin_client.patch(f"/api/users/{admin_user.id}/deactivate")
    assert resp.status_code == 400


def test_reactivated_user_can_log_in_again(client, admin_client, member_user):
    admin_client.patch(f"/api/users/{member_user.id}/deactivate")
    reactivate = admin_client.patch(f"/api/users/{member_user.id}/reactivate")
    assert reactivate.status_code == 200
    assert reactivate.json()["is_active"] is True

    login = client.post("/api/auth/login", json={"email": "member@test.com", "password": "password123"})
    assert login.status_code == 200
