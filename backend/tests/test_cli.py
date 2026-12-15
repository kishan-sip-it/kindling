"""python -m app.cli create-admin and seed-sample (spec §3.3)."""

import io

from sqlalchemy import func, select

from app import cli
from app.models import MAIN_WORKSPACE_ID, Lead, Task, User
from app.security.passwords import verify_password
from tests.factories import make_user, make_workspace

PASSWORD = "correct-horse-battery-9"


def test_create_admin_from_stdin(db, monkeypatch, capsys):
    monkeypatch.setattr("sys.stdin", io.StringIO(PASSWORD + "\n"))
    code = cli.main(
        ["create-admin", "--email", "  Owner@Example.COM ", "--name", "Owner", "--workspace", "main",
         "--password-stdin"],
        session=db,
    )
    out = capsys.readouterr()
    assert code == 0
    assert PASSWORD not in out.out and PASSWORD not in out.err
    user = db.scalars(select(User).where(User.email == "owner@example.com")).one()
    assert user.role == "admin" and user.is_active
    assert str(user.workspace_id) == MAIN_WORKSPACE_ID
    assert verify_password(PASSWORD, user.hashed_password)


def test_create_admin_refuses_existing_email_and_unknown_workspace(db, monkeypatch, capsys):
    args = ["create-admin", "--email", "dup@example.com", "--name", "Dup", "--workspace", "main", "--password-stdin"]
    monkeypatch.setattr("sys.stdin", io.StringIO(PASSWORD + "\n"))
    assert cli.main(args, session=db) == 0
    monkeypatch.setattr("sys.stdin", io.StringIO(PASSWORD + "\n"))
    assert cli.main(args, session=db) == 1
    monkeypatch.setattr("sys.stdin", io.StringIO(PASSWORD + "\n"))
    assert cli.main(["create-admin", "--email", "x@example.com", "--name", "X", "--workspace", "nope",
                     "--password-stdin"], session=db) == 1
    monkeypatch.setattr("sys.stdin", io.StringIO("\n"))
    assert cli.main(["create-admin", "--email", "y@example.com", "--name", "Y", "--workspace", "main",
                     "--password-stdin"], session=db) == 1
    out = capsys.readouterr()
    assert PASSWORD not in out.out and PASSWORD not in out.err


def test_create_admin_refuses_common_password(db, monkeypatch, capsys):
    monkeypatch.setattr("sys.stdin", io.StringIO("password123\n"))
    code = cli.main(["create-admin", "--email", "c@example.com", "--name", "C", "--workspace", "main",
                     "--password-stdin"], session=db)
    assert code == 1
    assert "password123" not in capsys.readouterr().err


def _count(db, model, ws_id) -> int:
    return db.scalar(select(func.count()).select_from(model).where(model.workspace_id == str(ws_id))) or 0


def test_seed_sample_refuses_in_production(db, monkeypatch, capsys):
    ws = make_workspace(db, slug="sample")
    make_user(db, ws, role="admin")
    monkeypatch.setenv("APP_ENV", "production")
    assert cli.main(["seed-sample", "--workspace", "sample"], session=db) == 1
    assert _count(db, Lead, ws.id) == 0
    assert "production" in capsys.readouterr().err


def test_seed_sample_seeds_a_workspace(db, monkeypatch):
    ws = make_workspace(db, slug="sample")
    make_user(db, ws, role="admin")
    make_user(db, ws)
    assert cli.main(["seed-sample", "--workspace", "sample"], session=db) == 0
    assert _count(db, Lead, ws.id) == 40
    assert _count(db, Task, ws.id) == 25
    assert cli.main(["seed-sample", "--workspace", "nope"], session=db) == 1


def test_demo_logins_create_then_update_and_sign_in(db, monkeypatch, client):
    monkeypatch.setattr("sys.stdin", io.StringIO("AdminDemo2026!\nMemberDemo2026!\n"))
    assert cli.main(["demo-logins"], session=db) == 0
    admin = db.scalars(select(User).where(User.email == "admin@leadflow.demo")).one()
    member = db.scalars(select(User).where(User.email == "member@leadflow.demo")).one()
    assert admin.workspace_id == member.workspace_id
    assert admin.role == "admin" and member.role == "member"
    assert verify_password("AdminDemo2026!", admin.hashed_password)
    assert db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == admin.workspace_id)) > 0
    leads_before = db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == admin.workspace_id))

    # Running again only resets the passwords: no second workspace, no extra sample data.
    monkeypatch.setattr("sys.stdin", io.StringIO("NewAdmin2026!\nNewMember2026!\n"))
    assert cli.main(["demo-logins"], session=db) == 0
    db.refresh(admin)
    assert verify_password("NewAdmin2026!", admin.hashed_password)
    assert db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == admin.workspace_id)) == leads_before

    r = client.post("/api/auth/login", json={"email": "member@leadflow.demo", "password": "NewMember2026!"})
    assert r.status_code == 200


def test_demo_logins_refuses_in_production_and_weak_passwords(db, monkeypatch, capsys):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setattr("sys.stdin", io.StringIO("AdminDemo2026!\nMemberDemo2026!\n"))
    assert cli.main(["demo-logins"], session=db) == 1
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setattr("sys.stdin", io.StringIO("password123\nMemberDemo2026!\n"))
    assert cli.main(["demo-logins"], session=db) == 1
    assert db.scalars(select(User).where(User.email == "admin@leadflow.demo")).one_or_none() is None
