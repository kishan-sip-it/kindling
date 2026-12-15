"""services/report_service.py: the Reports screen (spec §4.2, §7.9).

Every function takes the range as [start, end) datetimes on local-day
boundaries of the caller's timezone (the router turns `from`/`to` dates
into these) and an optional owner (`me`, `none` or a person's id). Archived
leads never count. Money is in the workspace currency, as "12345.00".

Definitions:
  summary       open pipeline (open leads now), won value and win rate
                (won ÷ (won + lost) for leads closed in range, i.e. whose
                current stage began in range), median first response and
                % within the response SLA for the cohort created in range
                (a lead with no response counts once its SLA has run out)
  funnel        the cohort created in range: how many reached each stage
                (a lead in a later stage passed the earlier ones; lost leads
                count in "new" only and have their own row)
  sources       the cohort by source: leads, won, win rate, won value,
                median response; most leads first
  reps          per person: open leads and value now, won in range, overdue
                tasks now, median response for the cohort; sorted by name
  won_by_month  12 months ending with the range's last month
  aging         open stage × whole days in the stage (0–2, 3–7, 8–14,
                15–30, 30+), now
  lost_reasons  leads lost in range by reason, most first

Every number is a door: each row carries `filter`, a query string for
GET /api/leads that returns exactly the counted leads (same clauses as
services/lead_service.filter_clauses).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import urlencode
from uuid import UUID

from sqlalchemy import ColumnElement, and_, extract, func, or_, select, true
from sqlalchemy.orm import Session

from app import timeutil
from app.errors import AppError
from app.models import OPEN_STATUSES, Lead, Task, User
from app.scoping import scoped
from app.services import lead_service, task_service
from app.workspace_settings import read_settings

if TYPE_CHECKING:
    from app.deps import Ctx

FUNNEL_STAGES = ("new", "contacted", "qualified", "won")
AGING_BUCKETS: tuple[tuple[str, int, Optional[int]], ...] = (
    ("0-2", 0, 2), ("3-7", 3, 7), ("8-14", 8, 14), ("15-30", 15, 30), ("30+", 31, None),
)
MONTHS = 12
Pairs = list[tuple[str, str]]


# --- helpers ---------------------------------------------------------------------

def _money(value: Any) -> str:
    return f"{Decimal(value or 0):.2f}"


def _minutes(value: Optional[float]) -> Optional[float]:
    return round(float(value), 1) if value is not None else None


def _rate(part: int, whole: int) -> Optional[float]:
    return round(part / whole, 4) if whole else None


def _pct(part: int, whole: int) -> Optional[float]:
    return round(100 * part / whole, 1) if whole else None


def resolve_owner(db: Session, ctx: "Ctx", owner: Optional[str]) -> Optional[str]:
    """None, "none" or the id of a person in the caller's workspace (`me`
    is the caller). Anything else is 422 invalid_owner."""
    if owner is None or owner == "none":
        return owner
    if owner == "me":
        return str(ctx.user.id)
    try:
        owner_id = str(UUID(owner))
    except ValueError:
        owner_id = None
    if owner_id is None or db.scalar(scoped(db, User, ctx).where(User.id == owner_id)) is None:
        raise AppError(422, "invalid_owner", "Choose me, unassigned or a person in this workspace.", "owner")
    return owner_id


class _Scope:
    """The shared pieces of one report request."""

    def __init__(self, db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]):
        self.ctx = ctx
        self.tz = ctx.user.timezone
        self.now = timeutil.utcnow()
        self.start, self.end = start, end
        self.owner = resolve_owner(db, ctx, owner)
        self.first_day = timeutil.local_date(start, self.tz)
        self.last_day = timeutil.local_date(end - timedelta(microseconds=1), self.tz)
        settings = read_settings(ctx.workspace)
        self.currency = settings["currency"]
        self.sla = timedelta(hours=settings["response_sla_hours"])

    def owner_clause(self) -> ColumnElement[bool]:
        if self.owner is None:
            return true()
        if self.owner == "none":
            return Lead.assigned_to_id.is_(None)
        return Lead.assigned_to_id == self.owner

    def where(self) -> list[ColumnElement[bool]]:
        return [Lead.workspace_id == self.ctx.workspace_id, Lead.archived_at.is_(None), self.owner_clause()]

    def owner_pairs(self) -> Pairs:
        return [("owner", self.owner)] if self.owner else []

    def created_pairs(self) -> Pairs:
        return [("created_from", self.first_day.isoformat()), ("created_to", self.last_day.isoformat())]

    def changed_pairs(self, first: Optional[date] = None, last: Optional[date] = None) -> Pairs:
        return [("stage_changed_from", (first or self.first_day).isoformat()),
                ("stage_changed_to", (last or self.last_day).isoformat())]

    def query(self, pairs: Pairs, with_owner: bool = True) -> str:
        return urlencode(pairs + (self.owner_pairs() if with_owner else []))

    # Lead conditions shared by the reports.
    def created_in(self) -> ColumnElement[bool]:
        return and_(Lead.created_at >= self.start, Lead.created_at < self.end)

    def closed_in(self) -> ColumnElement[bool]:
        changed = lead_service.stage_changed()
        return and_(changed >= self.start, changed < self.end)


def _status_pairs(statuses: tuple[str, ...] | list[str]) -> Pairs:
    return [("status", s) for s in statuses]


def _is(*statuses: str) -> ColumnElement[bool]:
    return Lead.status.in_(statuses)


def _response_minutes() -> Any:
    seconds = extract("epoch", Lead.first_response_at - Lead.created_at)
    return func.greatest(seconds / 60.0, 0)


def _median_response(cohort: ColumnElement[bool]) -> Any:
    return (
        func.percentile_cont(0.5)
        .within_group(_response_minutes())
        .filter(and_(cohort, Lead.first_response_at.is_not(None)))
    )


def _sum_value(condition: ColumnElement[bool]) -> Any:
    return func.coalesce(func.sum(Lead.value_amount).filter(condition), 0)


# --- reports ---------------------------------------------------------------------

def summary(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> dict[str, Any]:
    s = _Scope(db, ctx, start, end, owner)
    cohort = s.created_in()
    won, lost = and_(_is("won"), s.closed_in()), and_(_is("lost"), s.closed_in())
    responded = and_(cohort, Lead.first_response_at.is_not(None))
    row = db.execute(
        select(
            _sum_value(_is(*OPEN_STATUSES)).label("open_value"),
            _sum_value(won).label("won_value"),
            func.count().filter(won).label("won"),
            func.count().filter(lost).label("lost"),
            _median_response(cohort).label("median"),
            func.count().filter(and_(responded, Lead.first_response_at <= Lead.created_at + s.sla)).label("in_sla"),
            # Responded, or still waiting after the SLA ran out (a lead whose
            # SLA is still running is neither in nor out yet).
            func.count().filter(and_(cohort, or_(Lead.first_response_at.is_not(None),
                                                 Lead.created_at < s.now - s.sla))).label("sla_due"),
        ).select_from(Lead).where(*s.where())
    ).one()
    won_n, lost_n = int(row.won), int(row.lost)
    return {
        "open_pipeline_value": _money(row.open_value),
        "won_value": _money(row.won_value),
        "win_rate": _rate(won_n, won_n + lost_n),
        "median_first_response_minutes": _minutes(row.median),
        "within_sla_pct": _pct(int(row.in_sla), int(row.sla_due)),
        "won": won_n,
        "lost": lost_n,
        "currency": s.currency,
        "filters": {
            "open_pipeline_value": s.query(_status_pairs(OPEN_STATUSES)),
            "won_value": s.query(_status_pairs(["won"]) + s.changed_pairs()),
            "win_rate": s.query(_status_pairs(["won", "lost"]) + s.changed_pairs()),
            "median_first_response_minutes": s.query(s.created_pairs()),
            "within_sla_pct": s.query(s.created_pairs()),
        },
    }


def funnel(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    # Reaching a stage = now in it or in a later one (lost leads only "new").
    reached = {stage: FUNNEL_STAGES[i:] for i, stage in enumerate(FUNNEL_STAGES)}
    reached["new"] = ()  # the whole cohort
    conditions = {stage: (_is(*statuses) if statuses else true()) for stage, statuses in reached.items()}
    conditions["lost"] = _is("lost")
    row = db.execute(
        select(*[func.count().filter(c).label(stage) for stage, c in conditions.items()],
               *[_sum_value(c).label(f"{stage}_value") for stage, c in conditions.items()])
        .select_from(Lead).where(*s.where(), s.created_in())
    ).one()
    counts = row._mapping
    rows: list[dict[str, Any]] = []
    previous: Optional[int] = None
    for stage in (*FUNNEL_STAGES, "lost"):
        count = int(counts[stage])
        is_lost = stage == "lost"
        rows.append({
            "status": stage,
            "count": count,
            "value": _money(counts[f"{stage}_value"]),
            "dropped": previous - count if previous is not None and not is_lost else None,
            "filter": s.query(_status_pairs(reached.get(stage) or (["lost"] if is_lost else [])) + s.created_pairs()),
        })
        previous = count
    return rows


def sources(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    cohort = s.created_in()
    result = db.execute(
        select(
            Lead.source,
            func.count().label("leads"),
            func.count().filter(_is("won")).label("won"),
            func.count().filter(_is("lost")).label("lost"),
            _sum_value(_is("won")).label("won_value"),
            _median_response(true()).label("median"),
        )
        .where(*s.where(), cohort)
        .group_by(Lead.source)
        .order_by(func.count().desc(), Lead.source.asc().nulls_last())
    ).all()
    return [
        {
            "source": r.source,
            "leads": int(r.leads),
            "won": int(r.won),
            "lost": int(r.lost),
            "win_rate": _rate(int(r.won), int(r.won) + int(r.lost)),
            "won_value": _money(r.won_value),
            "median_response_minutes": _minutes(r.median),
            # A lead without a source has no list filter of its own; its
            # row opens the whole cohort.
            "filter": s.query(([("source", r.source)] if r.source else []) + s.created_pairs()),
        }
        for r in result
    ]


def reps(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    if s.owner == "none":
        return []
    people = scoped(db, User, ctx)
    people = people.where(User.id == s.owner) if s.owner else people.where(User.is_active.is_(True))
    users = db.scalars(people.order_by(func.lower(User.full_name), User.id)).all()
    if not users:
        return []
    ids = [str(u.id) for u in users]
    is_open, won = _is(*OPEN_STATUSES), and_(_is("won"), s.closed_in())
    stats = {
        str(r.assigned_to_id): r
        for r in db.execute(
            select(
                Lead.assigned_to_id,
                func.count().filter(is_open).label("open"),
                _sum_value(is_open).label("open_value"),
                func.count().filter(won).label("won"),
                _sum_value(won).label("won_value"),
                _median_response(s.created_in()).label("median"),
            )
            .where(*s.where(), Lead.assigned_to_id.in_(ids))
            .group_by(Lead.assigned_to_id)
        )
    }
    overdue = dict(
        db.execute(
            select(Task.assignee_id, func.count())
            .where(Task.workspace_id == ctx.workspace_id, Task.assignee_id.in_(ids),
                   task_service.due_clause("overdue", s.now, s.tz))
            .group_by(Task.assignee_id)
        ).all()
    )
    overdue = {str(k): int(v) for k, v in overdue.items()}
    rows = []
    for user in users:
        uid = str(user.id)
        r = stats.get(uid)
        rows.append({
            "user_id": uid,
            "full_name": user.full_name,
            "is_active": user.is_active,
            "is_me": uid == str(ctx.user.id),
            "open": int(r.open) if r else 0,
            "open_value": _money(r.open_value if r else 0),
            "won": int(r.won) if r else 0,
            "won_value": _money(r.won_value if r else 0),
            "overdue_tasks": overdue.get(uid, 0),
            "median_response_minutes": _minutes(r.median) if r else None,
            "filter": s.query([("owner", uid)] + _status_pairs(OPEN_STATUSES), with_owner=False),
        })
    return rows


def _month_starts(last_day: date) -> list[date]:
    year, month = last_day.year, last_day.month
    out = []
    for _ in range(MONTHS):
        out.append(date(year, month, 1))
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return out[::-1]


def won_by_month(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    months = _month_starts(s.last_day)
    first = timeutil.start_of_local_day(months[0], s.tz)
    after = months[-1].replace(day=28) + timedelta(days=4)
    after = after.replace(day=1)
    stop = timeutil.start_of_local_day(after, s.tz)
    changed = lead_service.stage_changed()
    zone = timeutil.zone(s.tz).key
    month = func.to_char(func.date_trunc("month", func.timezone(zone, changed)), "YYYY-MM")
    found = {
        r.month: r
        for r in db.execute(
            select(month.label("month"), func.count().label("count"), _sum_value(true()).label("value"))
            .where(*s.where(), _is("won"), changed >= first, changed < stop)
            .group_by(month)
        )
    }
    rows = []
    for m in months:
        key = m.strftime("%Y-%m")
        last = (m.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        r = found.get(key)
        rows.append({
            "month": key,
            "count": int(r.count) if r else 0,
            "value": _money(r.value if r else 0),
            "filter": s.query(_status_pairs(["won"]) + s.changed_pairs(m, last)),
        })
    return rows


def aging(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    buckets = {label: lead_service.stage_age_clause(s.now, low, high) for label, low, high in AGING_BUCKETS}
    columns = []
    for i, cond in enumerate(buckets.values()):
        columns += [func.count().filter(cond).label(f"c{i}"), _sum_value(cond).label(f"v{i}")]
    found = {
        r.status: r._mapping
        for r in db.execute(
            select(Lead.status, func.count().label("count"), _sum_value(true()).label("value"), *columns)
            .where(*s.where(), _is(*OPEN_STATUSES))
            .group_by(Lead.status)
        )
    }
    rows = []
    for status in OPEN_STATUSES:
        r = found.get(status)
        cells = []
        for i, (label, low, high) in enumerate(AGING_BUCKETS):
            age: Pairs = [("stage_age_min", str(low))] + ([("stage_age_max", str(high))] if high is not None else [])
            cells.append({
                "bucket": label,
                "min_days": low,
                "max_days": high,
                "count": int(r[f"c{i}"]) if r else 0,
                "value": _money(r[f"v{i}"] if r else 0),
                "filter": s.query(_status_pairs([status]) + age),
            })
        rows.append({
            "status": status,
            "count": int(r["count"]) if r else 0,
            "value": _money(r["value"] if r else 0),
            "filter": s.query(_status_pairs([status])),
            "cells": cells,
        })
    return rows


def lost_reasons(db: Session, ctx: "Ctx", start: datetime, end: datetime, owner: Optional[str]) -> list[dict[str, Any]]:
    s = _Scope(db, ctx, start, end, owner)
    result = db.execute(
        select(Lead.lost_reason, func.count().label("count"), _sum_value(true()).label("value"))
        .where(*s.where(), _is("lost"), s.closed_in())
        .group_by(Lead.lost_reason)
        .order_by(func.count().desc(), Lead.lost_reason.asc().nulls_last())
    ).all()
    return [
        {
            "reason": r.lost_reason,
            "count": int(r.count),
            "value": _money(r.value),
            # v1 lost leads have no reason; their row opens every lost lead in range.
            "filter": s.query(_status_pairs(["lost"]) + ([("lost_reason", r.lost_reason)] if r.lost_reason else [])
                              + s.changed_pairs()),
        }
        for r in result
    ]
