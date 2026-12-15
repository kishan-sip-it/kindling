"""A small, hand-checked workspace for the Reports tests (spec §7.9).

The clock is frozen at NOW = 2026-03-31 12:00 UTC (17:30 IST). Everyone is
in Asia/Kolkata, so "March 2026" is 2026-02-28T18:30Z .. 2026-03-31T18:30Z.

Users: Asha Admin (admin), Riya Sharma and Arjun Mehta (the two reps).

Lead  status     owner  source    created (UTC)      first resp.  stage changed (UTC)  value     note
L1    new        Riya   website   Mar 25 10:00       none         Mar 25 10:00          50,000   SLA missed (no response)
L2    contacted  Riya   website   Mar 20 10:00       +30 min      Mar 20 10:30         100,000
L3    qualified  Arjun  referral  Mar 10 09:00       +120 min     Mar 28 09:00         200,000
L4    won        Riya   website   Mar 05 09:00       +60 min      Mar 15 12:00         300,000
L5    qualified  Arjun  referral  Mar 02 09:00       +360 min     Mar 24 12:00         150,000   age exactly 7 days
L6    lost       Riya   website   Mar 03 09:00       +10 min      Mar 12 12:00          80,000   No budget
L7    lost       Arjun  event     Mar 06 09:00       +300 min     Mar 20 12:00          40,000   Went with a competitor
L8    new        -      website   Mar 31 10:00       none         Mar 31 10:00            -      SLA still running
L9    won        Riya   website   Feb 01 09:00       +15 min      Feb 20 12:00         500,000   won in February
L10   contacted  Arjun  referral  Jan 10 09:00       +90 min      Jan 15 09:00         120,000   75 days in stage
L11   qualified  Riya   website   Feb 10 09:00       +45 min      Mar 26 12:00          60,000
L12   won        Arjun  event     Feb 15 09:00       +20 min      Feb 28 19:00         250,000   = Mar 1 00:30 IST

Tasks: Riya has one overdue task (Mar 30 05:00, on L2) and one date-only
task due Apr 2 (on L1); Arjun has one done task (due Mar 29, on L3).
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import Lead, Task, User, Workspace
from tests.factories import make_lead, make_user

NOW = datetime(2026, 3, 31, 12, 0, tzinfo=UTC)


def at(month: int, day: int, hour: int = 9, minute: int = 0) -> datetime:
    return datetime(2026, month, day, hour, minute, tzinfo=UTC)


@dataclass
class ReportWorld:
    ws: Workspace
    admin: User
    riya: User
    arjun: User
    leads: dict[str, Lead]
    tasks: dict[str, Task]


# name: (status, owner key, source, created, first response minutes, stage changed, value, lost reason)
LEADS = {
    "L1": ("new", "riya", "website", at(3, 25, 10), None, at(3, 25, 10), 50_000, None),
    "L2": ("contacted", "riya", "website", at(3, 20, 10), 30, at(3, 20, 10, 30), 100_000, None),
    "L3": ("qualified", "arjun", "referral", at(3, 10), 120, at(3, 28), 200_000, None),
    "L4": ("won", "riya", "website", at(3, 5), 60, at(3, 15, 12), 300_000, None),
    "L5": ("qualified", "arjun", "referral", at(3, 2), 360, at(3, 24, 12), 150_000, None),
    "L6": ("lost", "riya", "website", at(3, 3), 10, at(3, 12, 12), 80_000, "No budget"),
    "L7": ("lost", "arjun", "event", at(3, 6), 300, at(3, 20, 12), 40_000, "Went with a competitor"),
    "L8": ("new", None, "website", at(3, 31, 10), None, at(3, 31, 10), None, None),
    "L9": ("won", "riya", "website", at(2, 1), 15, at(2, 20, 12), 500_000, None),
    "L10": ("contacted", "arjun", "referral", at(1, 10), 90, at(1, 15), 120_000, None),
    "L11": ("qualified", "riya", "website", at(2, 10), 45, at(3, 26, 12), 60_000, None),
    "L12": ("won", "arjun", "event", at(2, 15), 20, at(2, 28, 19), 250_000, None),
}


def seed(db: Session, ws: Workspace) -> ReportWorld:
    admin = make_user(db, ws, role="admin", full_name="Asha Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    owners = {"riya": riya, "arjun": arjun, None: None}

    leads: dict[str, Lead] = {}
    for key, (status, owner, source, created, response, changed, value, reason) in LEADS.items():
        leads[key] = make_lead(
            db, ws, name=key, status=status, source=source,
            assigned_to_id=owners[owner].id if owners[owner] else None,
            created_at=created, updated_at=changed, stage_changed_at=changed,
            first_response_at=created + timedelta(minutes=response) if response is not None else None,
            last_activity_at=changed,
            value_amount=Decimal(value) if value is not None else None,
            currency="INR" if value is not None else None,
            lost_reason=reason,
        )

    def task(key: str, assignee: User, lead: Lead, due: datetime, has_time: bool, done=None) -> Task:
        row = Task(workspace_id=ws.id, assignee_id=assignee.id, created_by_id=assignee.id, lead_id=lead.id,
                   title=f"Follow up {lead.name}", kind="call", due_at=due, due_has_time=has_time, done_at=done)
        db.add(row)
        return row

    tasks = {
        "overdue": task("overdue", riya, leads["L2"], at(3, 30, 5), True),
        # Date-only: 23:59:59 IST on Apr 2.
        "upcoming": task("upcoming", riya, leads["L1"], datetime(2026, 4, 2, 18, 29, 59, tzinfo=UTC), False),
        "done": task("done", arjun, leads["L3"], at(3, 29), True, done=at(3, 29, 10)),
    }
    db.flush()
    return ReportWorld(ws=ws, admin=admin, riya=riya, arjun=arjun, leads=leads, tasks=tasks)
