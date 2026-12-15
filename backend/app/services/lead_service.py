"""
services/lead_service.py
--------------------------
Lead business logic. Routers only parse the request, call one of these
functions and shape the response. Every query is scoped to the caller's
workspace (app/scoping.py); permission rules come from app/policies.py.
Each change commits once, together with its activity row (spec §4.1).

Hook points: on_assigned and on_status_changed are lists of callables that
run inside the same transaction, before the commit:
  on_assigned(db, ctx, lead, old_assignee_id)
  on_status_changed(db, ctx, lead, old_status)
  on_public_lead(db, workspace, lead)   (no ctx: the public form has no session)
services/notify.py registers the in-app notifications on them.

Next step: a lead's next task is its earliest open task (by due date, an
undated task last); a lead without an open task has "No next step".
"""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Callable, Iterator, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import ColumnElement, and_, exists, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session, selectinload

from app import policies, timeutil
from app.deps import enforce_sandbox_cap
from app.errors import AppError
from app.models import (
    DEFAULT_TIMEZONE,
    OPEN_STATUSES,
    Lead,
    LeadStatus,
    Note,
    Task,
    User,
    Workspace,
    lead_tags,
)
from app.schemas.activities import ActivityCreate
from app.schemas.leads import EDITABLE_FIELDS, LeadCreate, LeadFilters, LeadUpdate, PublicLeadIn
from app.scoping import get_or_404, scoped
from app.services import audit
from app.services.activity_service import add_activity, denied, log_activity, touch
from app.services.demo_seed import SANDBOX_CAPS
from app.services.text import escape_like, normalize_email, phone_digits
from app.workspace_settings import read_settings

if TYPE_CHECKING:
    from app.deps import Ctx

on_assigned: list[Callable[..., None]] = []
on_status_changed: list[Callable[..., None]] = []
on_public_lead: list[Callable[..., None]] = []

SANDBOX_LEAD_CAP = SANDBOX_CAPS["leads"]

MAX_DUPLICATES = 5
MAX_RELATED = 5
MIN_PHONE_DIGITS = 6  # shorter digit strings are too ambiguous to call a duplicate
FREE_MAIL_DOMAINS = frozenset(
    {"gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com",
     "icloud.com", "me.com", "rediffmail.com", "aol.com", "proton.me", "protonmail.com"}
)
_PHONE_QUERY = re.compile(r"[\d\s+().-]+")


class PermissionDenied(AppError):
    """A business-rule permission violation (HTTP 403)."""

    def __init__(self, message: str, code: str = "forbidden"):
        super().__init__(403, code, message)


# --- helpers ---------------------------------------------------------------

def _now() -> datetime:
    return timeutil.utcnow()


def _tz(ctx: "Ctx") -> ZoneInfo:
    try:
        return ZoneInfo(ctx.user.timezone or DEFAULT_TIMEZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(DEFAULT_TIMEZONE)


def _day_start(d: date, tz: ZoneInfo) -> datetime:
    return datetime.combine(d, time.min, tzinfo=tz)


def _month_start(now: datetime, tz: ZoneInfo) -> datetime:
    return _day_start(now.astimezone(tz).date().replace(day=1), tz)


def _phone_expr():
    return func.regexp_replace(func.coalesce(Lead.phone, ""), r"\D", "", "g")


def _phone_match(digits: str) -> ColumnElement[bool]:
    """Same digits, or the same last 10 digits (one number with and without
    the country code: +91 98765 43210 and 098765 43210)."""
    expr = _phone_expr()
    if len(digits) >= 10:
        return or_(expr == digits, func.right(expr, 10) == digits[-10:])
    return expr == digits


def _same_phone(digits: str, other: str) -> bool:
    if len(digits) < MIN_PHONE_DIGITS:
        return False
    return other == digits or (len(digits) >= 10 and other[-10:] == digits[-10:])


def _jsonable(value: Any) -> Any:
    if isinstance(value, Decimal):
        return f"{value:.2f}"
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _currency_for(ctx: "Ctx", value_amount: Optional[Decimal]) -> Optional[str]:
    """The workspace currency, stamped whenever a value is written (spec §3.2 0005)."""
    return read_settings(ctx.workspace)["currency"] if value_amount is not None else None


def _deny_edit(ctx: "Ctx", lead: Lead) -> None:
    denial = policies.edit_denial(ctx.user, lead)
    if denial:
        raise denied(denial)


def _require_archive_right(ctx: "Ctx") -> None:
    if not policies.can_archive(ctx.user):
        raise PermissionDenied("Only an admin can archive, restore or delete leads.", "admin_only")


def _active_member(db: Session, ctx: "Ctx", user_id: object, field: str) -> User:
    target = db.scalars(scoped(db, User, ctx).where(User.id == str(user_id))).one_or_none()
    if target is None or not target.is_active:
        raise AppError(422, "invalid_assignee", "Choose an active person in this workspace.", field)
    return target


def has_open_task() -> ColumnElement[bool]:
    """Correlated EXISTS: the lead in the outer query has an open task."""
    return exists().where(Task.lead_id == Lead.id, Task.done_at.is_(None))


def _next_due() -> Any:
    """Due time of the lead's earliest open task (NULL when it has none)."""
    return (
        select(func.min(Task.due_at))
        .where(Task.lead_id == Lead.id, Task.done_at.is_(None))
        .correlate(Lead)
        .scalar_subquery()
    )


def _open_tasks_query(db: Session, ctx: "Ctx"):
    return scoped(db, Task, ctx).where(Task.done_at.is_(None))


def _open_task_count(db: Session, ctx: "Ctx", lead: Lead) -> int:
    query = _open_tasks_query(db, ctx).where(Task.lead_id == str(lead.id))
    return int(db.scalar(select(func.count()).select_from(query.subquery())) or 0)


def open_tasks(db: Session, ctx: "Ctx", lead_id: object) -> list[Task]:
    """The lead's open tasks, earliest due first (undated last)."""
    return list(db.scalars(
        _open_tasks_query(db, ctx)
        .where(Task.lead_id == str(lead_id))
        .order_by(Task.due_at.asc().nulls_last(), Task.created_at.asc(), Task.id)
    ))


def next_tasks(db: Session, ctx: "Ctx", lead_ids: list[object]) -> dict[str, Task]:
    """{lead id: its next task} for the given leads, in one query."""
    if not lead_ids:
        return {}
    rows = db.scalars(
        _open_tasks_query(db, ctx)
        .where(Task.lead_id.in_([str(i) for i in lead_ids]))
        .order_by(Task.lead_id, Task.due_at.asc().nulls_last(), Task.created_at.asc(), Task.id)
        .ext(distinct_on(Task.lead_id))
    )
    return {str(t.lead_id): t for t in rows}


# --- public form (spec §4.2 Public) ----------------------------------------------

def sandbox_full(db: Session, ws: Workspace) -> bool:
    """A demo workspace holds at most SANDBOX_LEAD_CAP leads (spec §6.3)."""
    if not ws.is_demo:
        return False
    # Unscoped by ctx (the public form has no session): counts the leads of
    # this one workspace, resolved from its form key.
    count = db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == ws.id))
    return int(count or 0) >= SANDBOX_LEAD_CAP


def create_public_lead(
    db: Session, ws: Workspace, data: PublicLeadIn, request_meta: Optional[dict[str, Any]] = None
) -> Lead:
    """A lead from the public form (hosted form or the legacy v1 endpoint):
    source website, unassigned, with its UTM/referrer/landing path. Every
    active admin of the workspace gets a new_web_lead notification. Spam
    checks (honeypot, time trap, rate limits, sandbox cap) are the router's
    job; this only stores. One commit with the activity and notifications."""
    now = _now()
    lead = Lead(
        workspace_id=ws.id,
        name=data.name,
        email=data.email,
        phone=data.phone,
        company=data.company,
        company_size=data.company_size,
        message=data.message,
        source="website",
        status=LeadStatus.new.value,
        utm_source=data.utm_source,
        utm_medium=data.utm_medium,
        utm_campaign=data.utm_campaign,
        referrer=data.referrer,
        landing_path=data.landing_path,
        stage_changed_at=now,
        last_activity_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(lead)
    db.flush()
    meta = {"source": "website", **(request_meta or {})}
    log_activity(db, lead=lead, action="created", detail="Submitted via public capture form", actor_id=None,
                 meta=meta)
    for hook in on_public_lead:
        hook(db, ws, lead)
    db.commit()
    db.refresh(lead)
    return lead


# --- list --------------------------------------------------------------------

def stage_changed() -> Any:
    """When the lead entered its current stage (v1 rows may lack stage_changed_at)."""
    return func.coalesce(Lead.stage_changed_at, Lead.created_at)


def stage_age_clause(now: datetime, min_days: Optional[int], max_days: Optional[int]) -> ColumnElement[bool]:
    """Whole days in the current stage between min_days and max_days
    (inclusive; None is open-ended). Reports' aging grid uses this too."""
    clauses: list[ColumnElement[bool]] = []
    if min_days is not None:
        clauses.append(stage_changed() <= now - timedelta(days=min_days))
    if max_days is not None:
        clauses.append(stage_changed() > now - timedelta(days=max_days + 1))
    return and_(*clauses)


def view_clause(view: str, ctx: "Ctx", now: datetime) -> ColumnElement[bool]:
    is_open = Lead.status.in_(OPEN_STATUSES)
    if view == "waiting":
        # Claimed, but nobody has called, emailed or moved it yet.
        return and_(is_open, Lead.assigned_to_id.is_not(None), Lead.first_response_at.is_(None))
    if view == "stale":
        stale_days = read_settings(ctx.workspace)["stale_days"]
        last_touch = func.coalesce(Lead.last_activity_at, Lead.created_at)
        return and_(is_open, last_touch < now - timedelta(days=stale_days))
    if view == "no_next_step":
        return and_(is_open, ~has_open_task())
    if view == "won_this_month":
        return and_(Lead.status == LeadStatus.won.value, Lead.stage_changed_at >= _month_start(now, _tz(ctx)))
    raise ValueError(view)


def filter_clauses(f: LeadFilters, ctx: "Ctx", now: datetime) -> list[ColumnElement[bool]]:
    tz = _tz(ctx)
    where: list[ColumnElement[bool]] = []
    if f.archived == "0":
        where.append(Lead.archived_at.is_(None))
    elif f.archived == "only":
        where.append(Lead.archived_at.is_not(None))
    if f.status:
        where.append(Lead.status.in_([LeadStatus(s).value for s in f.status]))
    if f.owner == "me":
        where.append(Lead.assigned_to_id == ctx.user.id)
    elif f.owner == "none":
        where.append(Lead.assigned_to_id.is_(None))
    elif f.owner:
        where.append(Lead.assigned_to_id == f.owner)
    if f.assigned_to_id:
        where.append(Lead.assigned_to_id == str(f.assigned_to_id))
    if f.source:
        where.append(Lead.source == f.source)
    text = f.text
    if text:
        pattern = f"%{escape_like(text)}%"
        matches = [col.ilike(pattern, escape="\\") for col in (Lead.name, Lead.email, Lead.company)]
        digits = phone_digits(text)
        if len(digits) >= 3 and _PHONE_QUERY.fullmatch(text):
            matches.append(_phone_expr().like(f"%{digits}%"))
        where.append(or_(*matches))
    if f.value_min is not None:
        where.append(Lead.value_amount >= f.value_min)
    if f.value_max is not None:
        where.append(Lead.value_amount <= f.value_max)
    if f.created_from:
        where.append(Lead.created_at >= _day_start(f.created_from, tz))
    if f.created_to:
        where.append(Lead.created_at < _day_start(f.created_to + timedelta(days=1), tz))
    if f.close_before:
        where.append(Lead.expected_close_date <= f.close_before)
    if f.stage_changed_from:
        where.append(stage_changed() >= _day_start(f.stage_changed_from, tz))
    if f.stage_changed_to:
        where.append(stage_changed() < _day_start(f.stage_changed_to + timedelta(days=1), tz))
    if f.stage_age_min is not None or f.stage_age_max is not None:
        where.append(stage_age_clause(now, f.stage_age_min, f.stage_age_max))
    if f.lost_reason:
        where.append(Lead.lost_reason == f.lost_reason)
    if f.view:
        where.append(view_clause(f.view, ctx, now))
    if f.tag:
        # Any of the tags. lead_tags has no workspace_id: the outer query is
        # scoped to the caller's leads, so a foreign tag id matches nothing.
        tagged = select(lead_tags.c.lead_id).where(lead_tags.c.tag_id.in_([str(t) for t in f.tag]))
        where.append(Lead.id.in_(tagged))
    return where


def order_by(sort: str) -> list[Any]:
    last_touch = func.coalesce(Lead.last_activity_at, Lead.created_at)
    orders = {
        "created_at": [Lead.created_at.asc()],
        "-created_at": [Lead.created_at.desc()],
        "value": [Lead.value_amount.asc().nulls_last()],
        "-value": [Lead.value_amount.desc().nulls_last()],
        "last_activity_at": [last_touch.asc()],
        "-last_activity_at": [last_touch.desc()],
        # Soonest next step first; leads without a dated open task last.
        "next_due": [_next_due().asc().nulls_last(), Lead.created_at.desc()],
        "name": [func.lower(Lead.name).asc()],
    }
    return [*orders[sort], Lead.id.asc()]  # id keeps pages stable


def lead_counts(db: Session, ctx: "Ctx", now: Optional[datetime] = None) -> dict[str, int]:
    """Quick-view counts for the caller, in one query. Each equals the total
    of the list filter behind it (every number is a door):
      mine owner=me · unassigned owner=none · open status=new,contacted,qualified
      waiting / stale / no_next_step / won_this_month view=… · archived archived=only
    """
    now = now or _now()
    live = Lead.archived_at.is_(None)
    clauses = {
        "mine": Lead.assigned_to_id == ctx.user.id,
        "unassigned": Lead.assigned_to_id.is_(None),
        "open": Lead.status.in_(OPEN_STATUSES),
        "waiting": view_clause("waiting", ctx, now),
        "stale": view_clause("stale", ctx, now),
        "no_next_step": view_clause("no_next_step", ctx, now),
        "won_this_month": view_clause("won_this_month", ctx, now),
    }
    columns = [func.count().filter(and_(live, clause)).label(name) for name, clause in clauses.items()]
    columns.append(func.count().filter(Lead.archived_at.is_not(None)).label("archived"))
    row = db.execute(select(*columns).select_from(Lead).where(Lead.workspace_id == ctx.workspace_id)).one()
    return {name: int(value or 0) for name, value in row._mapping.items()}


def list_leads(
    db: Session, ctx: "Ctx", f: LeadFilters, page: int = 1, page_size: int = 50
) -> tuple[list[Lead], int, dict[str, int]]:
    now = _now()
    query = scoped(db, Lead, ctx).where(*filter_clauses(f, ctx, now))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    items = db.scalars(
        query.options(selectinload(Lead.assigned_to))
        .order_by(*order_by(f.sort))
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return list(items), int(total or 0), lead_counts(db, ctx, now)


EXPORT_BATCH = 500


def export_leads(db: Session, ctx: "Ctx", f: LeadFilters) -> tuple[int, Iterator[Lead]]:
    """The leads of the current filter for CSV export, in the list's order,
    fetched EXPORT_BATCH rows at a time (owner and tags loaded per batch).
    Only admins export, or members when the workspace allows it (403
    export_not_allowed). Records the `export` audit event and commits it
    before the rows stream."""
    if not policies.can_export(ctx.user, read_settings(ctx.workspace)):
        raise PermissionDenied("Ask an admin to turn on CSV export for members.", "export_not_allowed")
    now = _now()
    query = scoped(db, Lead, ctx).where(*filter_clauses(f, ctx, now))
    total = int(db.scalar(select(func.count()).select_from(query.subquery())) or 0)
    filters = f.model_dump(mode="json", exclude_defaults=True)
    audit.record(db, ctx, "export", meta={"count": total, "filters": filters})
    db.commit()
    rows = db.scalars(
        query.options(selectinload(Lead.assigned_to))
        .order_by(*order_by(f.sort))
        .execution_options(yield_per=EXPORT_BATCH)
    )
    return total, iter(rows)


# --- single lead -----------------------------------------------------------------

def get_lead(db: Session, ctx: "Ctx", lead_id: object) -> Lead:
    return get_or_404(db, Lead, lead_id, ctx, "lead_not_found")


def find_duplicates(
    db: Session,
    ctx: "Ctx",
    email: Optional[str],
    phone: Optional[str],
    exclude_id: Optional[object] = None,
) -> list[Lead]:
    """Leads with the same email (case-insensitive, trimmed) or the same phone digits."""
    matches = []
    email = normalize_email(email or "")
    if email:
        matches.append(func.lower(Lead.email) == email)
    digits = phone_digits(phone)
    if len(digits) >= MIN_PHONE_DIGITS:
        matches.append(_phone_match(digits))
    if not matches:
        return []
    query = scoped(db, Lead, ctx).where(or_(*matches))
    if exclude_id is not None:
        query = query.where(Lead.id != str(exclude_id))
    return list(db.scalars(query.order_by(Lead.created_at.desc(), Lead.id).limit(MAX_DUPLICATES)))


def _lead_total(db: Session, ctx: "Ctx") -> int:
    """Every lead row of the workspace, archived ones included (the sandbox cap)."""
    return int(db.scalar(scoped(db, Lead, ctx).with_only_columns(func.count())) or 0)


def create_lead(db: Session, ctx: "Ctx", data: LeadCreate) -> tuple[Lead, list[Lead]]:
    """Members become the owner; an admin may pick one. Source defaults to
    manual. Returns the lead and the leads it may duplicate."""
    owner: Optional[User] = None
    if not ctx.is_admin:
        owner = ctx.user
    elif data.assignee_id is not None:
        owner = _active_member(db, ctx, data.assignee_id, "assignee_id")
    if ctx.workspace.is_demo:
        enforce_sandbox_cap(ctx, "leads", _lead_total(db, ctx))

    duplicates = find_duplicates(db, ctx, data.email, data.phone)
    now = _now()
    lead = Lead(
        workspace_id=ctx.workspace_id,
        name=data.name,
        email=data.email,
        phone=data.phone,
        company=data.company,
        company_size=data.company_size,
        message=data.message,
        source=data.source,
        status=LeadStatus.new.value,
        assigned_to_id=owner.id if owner else None,
        created_by_id=ctx.user.id,
        value_amount=data.value_amount,
        currency=_currency_for(ctx, data.value_amount),
        expected_close_date=data.expected_close_date,
        stage_changed_at=now,
        last_activity_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(lead)
    db.flush()
    log_activity(db, lead=lead, action="created", actor_id=ctx.user.id, detail="Added by hand",
                 meta={"source": data.source})
    if owner is not None:
        for hook in on_assigned:
            hook(db, ctx, lead, None)
    db.commit()
    db.refresh(lead)
    return lead, duplicates


def update_lead(db: Session, ctx: "Ctx", lead_id: object, data: LeadUpdate) -> Lead:
    """Change the fields sent; one `updated` row with meta.changes = {field: [old, new]}."""
    lead = get_lead(db, ctx, lead_id)
    _deny_edit(ctx, lead)
    changes: dict[str, list[Any]] = {}
    for field in EDITABLE_FIELDS:
        if field not in data.model_fields_set:
            continue
        old, new = getattr(lead, field), getattr(data, field)
        if old == new:
            continue
        changes[field] = [_jsonable(old), _jsonable(new)]
        setattr(lead, field, new)
    if not changes:
        return lead
    if "value_amount" in changes:
        lead.currency = _currency_for(ctx, lead.value_amount)
    lead.updated_at = _now()
    log_activity(db, lead=lead, action="updated", actor_id=ctx.user.id, meta={"changes": changes})
    db.commit()
    db.refresh(lead)
    return lead


def apply_status(
    db: Session, ctx: "Ctx", lead: Lead, new: str, lost_reason: Optional[str], now: datetime,
    *, require_reason: bool = True,
) -> bool:
    """Move `lead` to stage `new` with its activity row and hooks, without
    committing (single moves and bulk share it). Returns False for the same
    stage (no-op, no row). Lost needs a reason unless `require_reason` is
    off (Undo puts back a v1 lead that was lost without one)."""
    old = lead.status
    if new == old:
        return False
    meta: dict[str, Any] = {"from": old, "to": new}
    reason = (lost_reason or "").strip()
    lost = new == LeadStatus.lost.value
    if lost:
        if not reason and require_reason:
            raise AppError(422, "lost_reason_required", "Pick a reason before marking this lead as lost.",
                           "lost_reason")
        if reason:
            meta["reason"] = reason

    lead.status = new
    lead.stage_changed_at = now
    lead.lost_reason = (reason or None) if lost else None
    touch(lead, now, response=True)
    log_activity(db, lead=lead, action="lost" if lost else "status_changed", actor_id=ctx.user.id,
                 detail=f"{old} → {new}", meta=meta)
    for hook in on_status_changed:
        hook(db, ctx, lead, old)
    return True


def change_status(
    db: Session, ctx: "Ctx", lead_id: object, status: object, lost_reason: Optional[str]
) -> tuple[Lead, int]:
    """Move a lead to another stage. Lost needs a reason; the same stage is a
    no-op; a human stage move starts the response clock if it has not
    started. Returns the lead and its open task count ("Close N open tasks?")."""
    lead = get_lead(db, ctx, lead_id)
    _deny_edit(ctx, lead)
    if apply_status(db, ctx, lead, LeadStatus(status).value, lost_reason, _now()):
        db.commit()
        db.refresh(lead)
    return lead, _open_task_count(db, ctx, lead)


def active_member(db: Session, ctx: "Ctx", user_id: object, field: str = "assignee_id") -> User:
    """An active person of the caller's workspace, else 422 invalid_assignee."""
    return _active_member(db, ctx, user_id, field)


def apply_assign(db: Session, ctx: "Ctx", lead: Lead, target: Optional[User], now: datetime) -> bool:
    """Give `lead` to `target` (None = unassign) with its activity row and
    hooks, without committing. Returns False when the owner is unchanged."""
    old = lead.assigned_to_id
    if (str(old) if old else None) == (str(target.id) if target else None):
        return False
    lead.assigned_to_id = target.id if target else None
    lead.updated_at = now
    if target:
        log_activity(db, lead=lead, action="assigned", actor_id=ctx.user.id,
                     detail=f"Assigned to {target.full_name}",
                     meta={"to_id": str(target.id), "to_name": target.full_name})
    else:
        log_activity(db, lead=lead, action="unassigned", actor_id=ctx.user.id, detail="Unassigned",
                     meta={"to_id": None, "to_name": None})
    for hook in on_assigned:
        hook(db, ctx, lead, old)
    return True


def assign(db: Session, ctx: "Ctx", lead_id: object, assignee_id: Optional[object]) -> Lead:
    """Admins assign to any active person or unassign; members claim an
    unassigned lead or unassign themselves (policies.can_assign)."""
    lead = get_lead(db, ctx, lead_id)
    target_id = str(assignee_id) if assignee_id is not None else None
    if not policies.can_assign(ctx.user, lead, target_id):
        if lead.assigned_to_id is None:
            raise PermissionDenied("You can claim this lead for yourself. Only an admin can assign it to someone else.")
        raise PermissionDenied("This lead belongs to someone else. Only an admin can reassign it.")
    target = _active_member(db, ctx, target_id, "assignee_id") if target_id else None
    if apply_assign(db, ctx, lead, target, _now()):
        db.commit()
        db.refresh(lead)
    return lead


def archive(db: Session, ctx: "Ctx", lead_id: object) -> Lead:
    _require_archive_right(ctx)
    lead = get_lead(db, ctx, lead_id)
    if lead.archived_at is None:
        lead.archived_at = _now()
        log_activity(db, lead=lead, action="archived", actor_id=ctx.user.id)
        db.commit()
        db.refresh(lead)
    return lead


def restore(db: Session, ctx: "Ctx", lead_id: object) -> Lead:
    _require_archive_right(ctx)
    lead = get_lead(db, ctx, lead_id)
    if lead.archived_at is not None:
        lead.archived_at = None
        log_activity(db, lead=lead, action="restored", actor_id=ctx.user.id)
        db.commit()
        db.refresh(lead)
    return lead


def hard_delete(db: Session, ctx: "Ctx", lead_id: object) -> None:
    """Admins only, and only archived leads (archive first, then delete)."""
    _require_archive_right(ctx)
    lead = get_lead(db, ctx, lead_id)
    if lead.archived_at is None:
        raise AppError(409, "not_archived", "Archive this lead before deleting it.")
    db.delete(lead)  # its notes and activity rows go with it (ORM cascade)
    db.commit()


def related(db: Session, ctx: "Ctx", lead_id: object) -> list[dict[str, Any]]:
    """Up to 5 other leads in the workspace: possible duplicates (same email
    or phone) first, then the same company, then the same email domain
    (free-mail domains such as gmail.com never count)."""
    lead = get_lead(db, ctx, lead_id)
    email = normalize_email(lead.email or "")
    domain = email.rpartition("@")[2] if "@" in email else ""
    company = (lead.company or "").strip().lower()
    digits = phone_digits(lead.phone)

    matches = [func.lower(Lead.email) == email] if email else []
    if len(digits) >= MIN_PHONE_DIGITS:
        matches.append(_phone_match(digits))
    if company:
        matches.append(func.lower(func.trim(Lead.company)) == company)
    if domain and domain not in FREE_MAIL_DOMAINS:
        matches.append(func.lower(Lead.email).like(f"%@{escape_like(domain)}", escape="\\"))
    if not matches:
        return []

    candidates = db.scalars(
        scoped(db, Lead, ctx)
        .where(Lead.id != str(lead.id), or_(*matches))
        .order_by(Lead.created_at.desc(), Lead.id)
        .limit(50)
    ).all()

    def reason(other: Lead) -> str:
        if (email and normalize_email(other.email or "") == email) or _same_phone(digits, phone_digits(other.phone)):
            return "duplicate"
        if company and (other.company or "").strip().lower() == company:
            return "same_company"
        return "same_domain"

    rank = {"duplicate": 0, "same_company": 1, "same_domain": 2}
    found = sorted(((reason(o), o) for o in candidates), key=lambda pair: rank[pair[0]])
    return [
        {"id": o.id, "name": o.name, "company": o.company, "status": o.status, "reason": r}
        for r, o in found[:MAX_RELATED]
    ]


def add_note(db: Session, ctx: "Ctx", lead_id: object, content: str) -> Note:
    """v1 POST /notes: an activity of kind note."""
    return add_activity(db, ctx, lead_id, ActivityCreate(kind="note", content=content))
