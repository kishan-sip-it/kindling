"""Test factories. Every row is added to the given session and flushed, so it
lives inside the test's outer transaction and is rolled back afterwards."""

import uuid

from sqlalchemy.orm import Session

from app.models import MAIN_WORKSPACE_ID, Lead, User, Workspace
from app.security.passwords import hash_password

_counter = iter(range(1, 10**9))


def main_workspace(db: Session) -> Workspace:
    """The `main` workspace that migration 0003 inserts (it always exists)."""
    return db.get(Workspace, MAIN_WORKSPACE_ID)


def make_workspace(db: Session, slug: str = "w1", is_demo: bool = False, **kw) -> Workspace:
    ws = Workspace(
        name=kw.pop("name", f"Workspace {slug}"),
        slug=slug,
        is_demo=is_demo,
        public_form_key=kw.pop("public_form_key", uuid.uuid4().hex[:22]),
        **kw,
    )
    db.add(ws)
    db.flush()
    return ws


def make_user(
    db: Session,
    ws: Workspace,
    role: str = "member",
    email: str | None = None,
    password: str = "correct-horse-1",
    **kw,
) -> User:
    n = next(_counter)
    user = User(
        workspace_id=ws.id,
        email=(email or f"user{n}-{uuid.uuid4().hex[:6]}@example.com").strip().lower(),
        full_name=kw.pop("full_name", f"User {n}"),
        hashed_password=hash_password(password),
        role=role,
        **kw,
    )
    db.add(user)
    db.flush()
    return user


def make_lead(db: Session, ws: Workspace, **kw) -> Lead:
    n = next(_counter)
    lead = Lead(
        workspace_id=ws.id,
        name=kw.pop("name", f"Lead {n}"),
        email=kw.pop("email", f"lead{n}@example.com"),
        status=kw.pop("status", "new"),
        source=kw.pop("source", "manual"),
        **kw,
    )
    db.add(lead)
    db.flush()
    return lead
