"""services/demo_seed.py: the demo sandbox (spec §6.3).

create_sandbox() makes a throwaway workspace (is_demo, expires in 24 h)
with three people and seeded data; seed() fills any workspace with the same
sample data (also used by `python -m app.cli seed-sample`). Seeding is
deterministic per workspace id (random.Random(str(ws.id))); every date is
relative to `now`, so a sandbox always looks lived-in today.

purge_expired() deletes only workspaces with is_demo = true whose expires_at
has passed. The database trigger workspaces_protect_real refuses to delete
any other workspace too, so a bug here can never cascade into `main`.

Tags and saved views are seeded last, so adding them did not change the
leads, tasks and timeline a given workspace id produces. Seeding reuses a
workspace's existing tags by name, so seed-sample can run twice.
"""

from __future__ import annotations

import random
import secrets
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app import timeutil
from app.errors import AppError
from app.models import ActivityLog, Lead, Note, SavedView, Tag, Task, User, UserRole, Workspace, lead_tags
from app.services.user_service import demo_email
from app.services.workspace_service import new_form_key
from app.workspace_settings import read_settings

MAX_LIVE_SANDBOXES = 300
SANDBOX_TTL = timedelta(hours=24)
SANDBOX_CAPS = {"leads": 500, "users": 10, "import_rows": 250}
PURGE_ON_START = 5

SANDBOX_NAME = "Demo · Acme Solar"
SANDBOX_PEOPLE = (
    ("You (Demo admin)", UserRole.admin.value),
    ("Riya Sharma", UserRole.member.value),
    ("Arjun Mehta", UserRole.member.value),
)

# --- sample data --------------------------------------------------------------

LEAD_COUNT = 40
TASK_COUNT = 25
TIMELINE_COUNT = 60  # human timeline items (calls, emails, meetings, notes)

# 40 leads across every stage; the first TRIAGE new leads are unassigned.
STAGE_PLAN = ("new",) * 12 + ("contacted",) * 9 + ("qualified",) * 8 + ("won",) * 6 + ("lost",) * 5
TRIAGE = 6
SOURCE_WEIGHTS = (("website", 45), ("referral", 20), ("manual", 15), ("event", 10), ("import", 5), ("other", 5))
UTM_CHOICES = (
    ("google", "cpc", "rooftop-q1"),
    ("facebook", "paid_social", "solar-subsidy"),
    ("newsletter", "email", "monsoon-offer"),
    ("instagram", "paid_social", "net-metering"),
)
LANDING_PATHS = ("/", "/rooftop-solar", "/commercial", "/subsidy", "/contact")
REFERRERS = ("https://www.google.com/", "https://www.facebook.com/", "https://www.instagram.com/", None)

FIRST_NAMES = (
    "Aarav", "Ananya", "Vikram", "Meera", "Rohan", "Kavya", "Siddharth", "Priya", "Karan", "Ishita",
    "Rahul", "Neha", "Aditya", "Pooja", "Varun", "Sneha", "Nikhil", "Divya", "Manish", "Shreya",
    "Harsh", "Tanvi", "Amit", "Ritika", "Gaurav", "Swati", "Deepak", "Nandini", "Suresh", "Lakshmi",
)
LAST_NAMES = (
    "Iyer", "Kapoor", "Reddy", "Nair", "Joshi", "Menon", "Gupta", "Rao", "Patel", "Desai",
    "Bose", "Pillai", "Kulkarni", "Chopra", "Banerjee", "Shetty", "Malhotra", "Verma", "Hegde", "Sinha",
)
COMPANIES = (
    "Sunrise Textiles", "Green Valley School", "Lakeview Apartments", "Metro Cold Storage", "Shakti Foods",
    "Coastal Resorts", "Blue Ridge Hospital", "Patel Engineering", "Kaveri Dairy", "Orbit Logistics",
    "Saffron Hotels", "Nandi Granites", "Vista Offices", "Ganga Paper Mills", "Silverline Clinics",
    "Deccan Motors", "Riverbend Farms", "Lotus Apparel", "Harbor Fisheries", "Summit Tech Park",
)
COMPANY_SIZES = ("1-10", "11-50", "51-200", "201-500")
MESSAGES = (
    "We want rooftop solar for our office. Roof is about 4,000 sq ft.",
    "Looking for a quote for a 50 kW system with net metering.",
    "Our power bill is over ₹1,50,000 a month. Can solar help?",
    "Interested in the subsidy scheme for housing societies.",
    "Need a site survey for our factory shed next month.",
    None,
)
LOST_REASONS = ("No budget", "Went with a competitor", "No response", "Not a fit", "Bad timing")

ACTIVITY_SCRIPTS = (
    ("call", "connected", "Spoke about roof size and monthly bill. Wants a quote."),
    ("call", "no_answer", ""),
    ("call", "left_voicemail", "Left a voicemail about the site survey."),
    ("email", "replied", "Sent the brochure and price list. They replied with questions on warranty."),
    ("email", None, "Shared the subsidy paperwork checklist."),
    ("meeting", "meeting_booked", "Site visit booked with the facilities manager."),
    ("meeting", None, "Walked the roof. Shading from the water tank on the east side."),
    ("whatsapp", "replied", "Sent photos of a similar install. They liked the mounting."),
    ("note", None, "Decision maker is the CFO. Budget review at month end."),
    ("note", None, "Asked for a comparison with their current diesel backup costs."),
)
TASK_TITLES = {
    "call": ("Call {first} about the quote", "Follow up with {first} on the site survey",
             "Check in with {first} after the visit"),
    "email": ("Send {first} the revised proposal", "Email {first} the subsidy checklist"),
    "meeting": ("Site visit at {company}", "Proposal review with {first}"),
    "todo": ("Prepare the load calculation for {company}", "Get the roof drawings from {first}"),
}

# 4 tags (spec §6.3): name, swatch, and which leads get it.
SEED_TAGS = (
    ("Hot", "ember", lambda lead: lead.status in ("contacted", "qualified") and (lead.value_amount or 0) >= 600_000),
    ("Subsidy", "teal", lambda lead: lead.message is not None and "subsidy" in lead.message.lower()),
    ("Commercial", "sky", lambda lead: lead.company_size in ("51-200", "201-500")),
    ("Referral partner", "gold", lambda lead: lead.source == "referral"),
)
# 2 saved views (spec §6.3): one personal for the admin, one shared.
SEED_VIEWS = (
    ("My open deals", {"owner": "me", "status": ["new", "contacted", "qualified"], "sort": "next_due"}, False),
    ("Big deals", {"value_min": 500000, "status": ["contacted", "qualified"], "sort": "-value"}, True),
)

# Per person: how many tasks are overdue, due today, this week, later, done.
# The first person (the admin) always has at least 3 overdue and 3 due today.
TASK_PLAN = (
    {"overdue": 4, "today": 3, "week": 3, "later": 0, "done": 1},
    {"overdue": 2, "today": 2, "week": 3, "later": 1, "done": 1},
    {"overdue": 1, "today": 1, "week": 2, "later": 0, "done": 1},
)


def _unusable_hash() -> str:
    # Not a bcrypt hash, so no password ever verifies against it.
    return "!demo-" + secrets.token_hex(24)


def _weighted(rng: random.Random, pairs: tuple[tuple[str, int], ...]) -> str:
    return rng.choices([k for k, _ in pairs], weights=[w for _, w in pairs])[0]


def _value(rng: random.Random) -> Decimal:
    # ₹25,000 to ₹12,00,000 in steps of ₹5,000.
    return Decimal(rng.randrange(25_000, 1_200_001, 5_000))


def _between(rng: random.Random, start: datetime, end: datetime) -> datetime:
    if end <= start:
        return start
    return start + timedelta(seconds=rng.uniform(0, (end - start).total_seconds()))


def _names(rng: random.Random) -> list[str]:
    pairs = [(f, last) for f in FIRST_NAMES for last in LAST_NAMES]
    return [f"{f} {last}" for f, last in rng.sample(pairs, LEAD_COUNT)]


def _owners(users: list[User], n: int) -> list[User]:
    """Round robin, the admin (first) getting a slightly larger share."""
    order = [users[0]] + users if len(users) > 1 else users
    return [order[i % len(order)] for i in range(n)]


def seed(db: Session, ws: Workspace, users: list[User], now: datetime) -> None:
    """Add 40 leads, 25 tasks and 60 timeline items to `ws`. users[0] is the
    person Today is built for (≥3 overdue and ≥3 due today). Flushes, never
    commits."""
    if not users:
        raise ValueError("seed needs at least one user")
    rng = random.Random(str(ws.id))
    currency = read_settings(ws)["currency"]
    names = _names(rng)
    assigned_owners = _owners(users, LEAD_COUNT)

    leads: list[Lead] = []
    for i, (name, status) in enumerate(zip(names, STAGE_PLAN, strict=True)):
        first = name.split()[0]
        company = rng.choice(COMPANIES)
        source = _weighted(rng, SOURCE_WEIGHTS)
        recent = status == "new"
        created = now - timedelta(days=rng.uniform(0.2, 14 if recent else 90))
        owner: Optional[User] = None if (status == "new" and i < TRIAGE) else assigned_owners[i]
        lead = Lead(
            workspace_id=ws.id,
            name=name,
            email=f"{first.lower()}.{name.split()[1].lower()}@{company.lower().replace(' ', '')}.example",
            phone=f"+91 9{rng.randrange(10**8, 10**9)}",
            company=company,
            company_size=rng.choice(COMPANY_SIZES),
            message=rng.choice(MESSAGES) if source == "website" else None,
            source=source,
            status=status,
            assigned_to_id=owner.id if owner else None,
            created_by_id=None if source == "website" else (owner or users[0]).id,
            created_at=created,
            updated_at=created,
            stage_changed_at=created,
            last_activity_at=created,
        )
        if source == "website":
            lead.utm_source, lead.utm_medium, lead.utm_campaign = rng.choice(UTM_CHOICES)
            lead.referrer = rng.choice(REFERRERS)
            lead.landing_path = rng.choice(LANDING_PATHS)
        if status != "new" or rng.random() < 0.5:
            lead.value_amount = _value(rng)
            lead.currency = currency
        if status in ("contacted", "qualified"):
            lead.expected_close_date = (now + timedelta(days=rng.randint(7, 60))).date()
        if status != "new":
            changed = _between(rng, created, now - timedelta(hours=2))
            lead.stage_changed_at = changed
            lead.first_response_at = _between(rng, created, changed)
            # A few open deals go cold (no touch for weeks).
            cold = status in ("contacted", "qualified") and rng.random() < 0.3
            lead.last_activity_at = changed if cold else _between(rng, changed, now)
            lead.updated_at = lead.last_activity_at
        if status == "won":
            lead.expected_close_date = lead.stage_changed_at.date()
        if status == "lost":
            lead.lost_reason = rng.choice(LOST_REASONS)
        leads.append(lead)
    db.add_all(leads)
    db.flush()

    _seed_history(db, rng, ws, leads, users)
    _seed_timeline(db, rng, ws, leads, users, now)
    _seed_tasks(db, rng, ws, leads, users, now)
    _seed_tags_and_views(db, rng, ws, leads, users)
    db.flush()


def _seed_history(db: Session, rng: random.Random, ws: Workspace, leads: list[Lead], users: list[User]) -> None:
    rows = []
    for lead in leads:
        actor = None if lead.source == "website" else lead.created_by_id
        detail = "Submitted via public capture form" if lead.source == "website" else "Added by hand"
        rows.append(ActivityLog(workspace_id=ws.id, lead_id=lead.id, actor_id=actor, action="created",
                                detail=detail, meta={"source": lead.source}, created_at=lead.created_at))
        if lead.status != "new":
            mover = lead.assigned_to_id or users[0].id
            meta = {"from": "new", "to": lead.status}
            if lead.status == "lost":
                meta["reason"] = lead.lost_reason
            rows.append(ActivityLog(workspace_id=ws.id, lead_id=lead.id, actor_id=mover,
                                    action="lost" if lead.status == "lost" else "status_changed",
                                    detail=f"new → {lead.status}", meta=meta, created_at=lead.stage_changed_at))
    db.add_all(rows)


def _seed_timeline(db: Session, rng: random.Random, ws: Workspace, leads: list[Lead], users: list[User],
                   now: datetime) -> None:
    touched = [lead for lead in leads if lead.status != "new"] or leads
    notes = []
    for i in range(TIMELINE_COUNT):
        lead = touched[i % len(touched)]
        kind, outcome, content = rng.choice(ACTIVITY_SCRIPTS)
        when = _between(rng, lead.created_at, lead.last_activity_at or now)
        notes.append(Note(workspace_id=ws.id, lead_id=lead.id, author_id=lead.assigned_to_id or users[0].id,
                          kind=kind, outcome=outcome, content=content, occurred_at=when, created_at=when))
    db.add_all(notes)


def _due(bucket: str, rng: random.Random, now: datetime, tz: str) -> tuple[Optional[datetime], bool]:
    today = timeutil.local_date(now, tz)
    if bucket == "overdue":
        return timeutil.end_of_local_day(today - timedelta(days=rng.randint(1, 4)), tz), False
    if bucket == "today":
        # Date-only: due at the end of the local day, so it is "today" all day long.
        return timeutil.end_of_local_day(today, tz), False
    if bucket == "week":
        return _at(today + timedelta(days=rng.randint(1, 5)), rng.choice((10, 11, 15, 16)), tz), True
    if bucket == "later":
        return timeutil.end_of_local_day(today + timedelta(days=rng.randint(10, 20)), tz), False
    return timeutil.end_of_local_day(today - timedelta(days=rng.randint(1, 6)), tz), False  # done


def _at(d: date, hour: int, tz: str) -> datetime:
    return timeutil.start_of_local_day(d, tz) + timedelta(hours=hour, minutes=30)


def _seed_tasks(db: Session, rng: random.Random, ws: Workspace, leads: list[Lead], users: list[User],
                now: datetime) -> None:
    open_leads = [lead for lead in leads if lead.status in ("contacted", "qualified", "new") and lead.assigned_to_id]
    tasks = []
    for index, plan in enumerate(TASK_PLAN):
        person = users[index % len(users)]
        mine = [lead for lead in open_leads if lead.assigned_to_id == person.id] or open_leads or leads
        for bucket in ("overdue", "today", "week", "later", "done"):
            for _ in range(plan[bucket]):
                lead = mine[len(tasks) % len(mine)]
                kind = rng.choice(tuple(TASK_TITLES))
                title = rng.choice(TASK_TITLES[kind]).format(first=lead.name.split()[0], company=lead.company)
                due_at, has_time = _due(bucket, rng, now, person.timezone)
                tasks.append(Task(
                    workspace_id=ws.id, lead_id=lead.id, assignee_id=person.id, created_by_id=users[0].id,
                    title=title, kind=kind, due_at=due_at, due_has_time=has_time,
                    done_at=due_at if bucket == "done" else None,
                    created_at=now - timedelta(days=rng.randint(5, 20)),
                ))
    db.add_all(tasks)


def _seed_tags_and_views(db: Session, rng: random.Random, ws: Workspace, leads: list[Lead],
                         users: list[User]) -> None:
    # Unscoped by ctx (seeding has no session): this one workspace's tags.
    existing = {t.name.lower(): t for t in db.scalars(select(Tag).where(Tag.workspace_id == ws.id))}
    links: list[dict[str, object]] = []
    for name, color, applies in SEED_TAGS:
        tag = existing.get(name.lower())
        if tag is None:
            tag = Tag(id=uuid.uuid4(), workspace_id=ws.id, name=name, color=color)
            db.add(tag)
        chosen = [lead for lead in leads if applies(lead)]
        if not chosen:  # every tag is in use, whatever the draw
            chosen = [rng.choice(leads)]
        links.extend({"lead_id": lead.id, "tag_id": tag.id} for lead in chosen)
    db.flush()
    # One INSERT for every link (the leads' tags are not loaded yet, so
    # nothing in the session goes stale).
    db.execute(insert(lead_tags), links)
    db.add_all([
        SavedView(workspace_id=ws.id, owner_id=users[0].id, name=name, query=query, shared=shared, position=i)
        for i, (name, query, shared) in enumerate(SEED_VIEWS)
    ])


# --- sandbox lifecycle ---------------------------------------------------------

def create_sandbox(db: Session, now: datetime) -> tuple[Workspace, User]:
    """A new seeded demo workspace; returns it and its admin. Commits."""
    ws = Workspace(
        name=SANDBOX_NAME,
        slug=f"demo-{secrets.token_hex(8)}",
        is_demo=True,
        expires_at=now + SANDBOX_TTL,
        settings={"currency": "INR"},
        public_form_key=new_form_key(),
    )
    db.add(ws)
    db.flush()
    users = [
        User(workspace_id=ws.id, email=demo_email(), full_name=name, role=role,
             hashed_password=_unusable_hash(), password_login_enabled=False)
        for name, role in SANDBOX_PEOPLE
    ]
    db.add_all(users)
    db.flush()
    seed(db, ws, users, now)
    db.commit()
    return ws, users[0]


def live_count(db: Session, now: datetime) -> int:
    # Unscoped on purpose: the global sandbox cap counts every demo workspace.
    return int(db.scalar(
        select(func.count()).select_from(Workspace)
        .where(Workspace.is_demo.is_(True), Workspace.expires_at > now)
    ) or 0)


def purge_expired(db: Session, now: datetime, limit: Optional[int]) -> int:
    """Delete expired demo workspaces (oldest first, at most `limit`); their
    rows go with them (ON DELETE CASCADE). Returns how many. Commits."""
    # Unscoped on purpose (demo purge, spec §4.1): only is_demo rows qualify.
    query = (
        select(Workspace.id)
        .where(Workspace.is_demo.is_(True), Workspace.expires_at.is_not(None), Workspace.expires_at < now)
        .order_by(Workspace.expires_at, Workspace.id)
    )
    if limit is not None:
        query = query.limit(limit)
    ids = [str(i) for i in db.scalars(query)]
    if not ids:
        return 0
    db.execute(
        delete(Workspace).where(Workspace.id.in_(ids), Workspace.is_demo.is_(True)),
        execution_options={"synchronize_session": False},
    )
    db.commit()
    db.expire_all()
    return len(ids)


def delete_sandbox(db: Session, ws: Workspace) -> None:
    """Delete one demo workspace (Start over). Never a real one. Commits."""
    if not ws.is_demo or ws.expires_at is None:
        raise AppError(403, "not_demo", "This only works in the demo.")
    ws_id = str(ws.id)
    db.execute(
        delete(Workspace).where(Workspace.id == ws_id, Workspace.is_demo.is_(True), Workspace.expires_at.is_not(None)),
        execution_options={"synchronize_session": False},
    )
    db.commit()
    db.expire_all()
