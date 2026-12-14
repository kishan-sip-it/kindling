"""python -m app.cli create-admin (spec §3.3)."""

import io

from sqlalchemy import select

from app import cli
from app.models import MAIN_WORKSPACE_ID, User
from app.security.passwords import verify_password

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
