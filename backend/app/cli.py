"""cli.py: owner commands, run as `python -m app.cli <command>` (spec §3.3).

  create-admin --email X --name Y --workspace main [--password-stdin]
      Creates an active admin. The password comes from getpass, or from one
      line of stdin with --password-stdin (CI/E2E). It is never printed or logged.

The database is the one in DATABASE_URL, exactly as for the API.
"""

from __future__ import annotations

import argparse
import getpass
import sys
from typing import Callable

from sqlalchemy.orm import Session

from app.errors import AppError

MIN_PASSWORD_LENGTH = 10


def _read_password(from_stdin: bool) -> str:
    if from_stdin:
        return sys.stdin.readline().rstrip("\r\n")
    first = getpass.getpass("Password: ")
    if getpass.getpass("Repeat password: ") != first:
        raise ValueError("The two passwords differ.")
    return first


def _create_admin(db: Session, args: argparse.Namespace) -> int:
    from app.services import user_service

    workspace = user_service.get_workspace_by_slug(db, args.workspace)
    if workspace is None:
        print(f"No workspace with slug {args.workspace!r}.", file=sys.stderr)
        return 1
    try:
        password = _read_password(args.password_stdin)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 1
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"The password needs at least {MIN_PASSWORD_LENGTH} characters.", file=sys.stderr)
        return 1
    name = args.name.strip()
    if not name:
        print("The name is empty.", file=sys.stderr)
        return 1
    try:
        user = user_service.create_admin(db, workspace, args.email, name, password)
    except AppError as e:
        db.rollback()
        print(e.message, file=sys.stderr)
        return 1
    print(f"Created admin {user.email} in workspace {workspace.slug}.")
    return 0


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Kindling owner commands.")
    sub = parser.add_subparsers(dest="command", required=True)

    admin = sub.add_parser("create-admin", help="Create an active admin in a workspace.")
    admin.add_argument("--email", required=True)
    admin.add_argument("--name", required=True)
    admin.add_argument("--workspace", required=True, help="Workspace slug, usually main.")
    admin.add_argument("--password-stdin", action="store_true", help="Read the password from one line of stdin.")
    admin.set_defaults(handler=_create_admin)
    return parser


def main(argv: list[str] | None = None, *, session: Session | None = None) -> int:
    """Run one command. Tests pass `session`; otherwise a new session on DATABASE_URL is used."""
    args = _parser().parse_args(argv)
    handler: Callable[[Session, argparse.Namespace], int] = args.handler
    if session is not None:
        return handler(session, args)

    from app.database import SessionLocal

    db = SessionLocal()
    try:
        return handler(db, args)
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
