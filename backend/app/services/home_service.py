"""services/home_service.py: the Today screen and the pipeline board (spec §4.2, §7.4, §7.6).

Today, for scope "me" (the caller) or "team" (admins only, everyone):
  kpis          open pipeline value, new this week (since Monday, local
                time), won this month (value), overdue tasks
  overdue       open tasks due before now
  due_today     open tasks due later today (caller's timezone)
  waiting       claimed open leads with no first response, oldest first,
                with sla_due_at = created_at + response_sla_hours
  triage        new unassigned leads, oldest first (shared by everyone)
  going_cold    open leads untouched for more than stale_days
  no_next_step  open leads without an open task
Each list holds at most 8 items plus its *_total. Every list and count is
the same query as a Leads list filter or Tasks bucket ("every number is a
door"). Archived leads never show.

Pipeline: one column per stage with count, value sum and up to 50 leads,
under the same filters as the Leads list. A `status` filter limits the
columns; `offset` pages inside them ("Load more").
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, Literal

from sqlalchemy import ColumnElement, func, select, true
from sqlalchemy.orm import Session, selectinload

from app import timeutil
from app.errors import AppError
from app.models import LEAD_STATUSES, OPEN_STATUSES, Lead, LeadStatus, Task
from app.schemas.home import WaitingLeadOut
from app.schemas.leads import LeadFilters, lead_fields, lead_out
from app.schemas.tasks import task_out
from app.scoping import scoped
from app.services import lead_service, task_service
from app.workspace_settings import read_settings

if TYPE_CHECKING:
    from app.deps import Ctx

LIST_CAP = 8
COLUMN_PAGE = 50


def _count(db: Session, query) -> int:
    return int(db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0)


def _lead_list(db: Session, ctx: "Ctx", where: list[ColumnElement[bool]], order: list[Any]) -> tuple[list[Lead], int]:
    query = scoped(db, Lead, ctx).where(*where)
    items = db.scalars(
        query.options(selectinload(Lead.assigned_to)).order_by(*order, Lead.id).limit(LIST_CAP)
    ).all()
    return list(items), _count(db, query)


def _task_list(db: Session, ctx: "Ctx", where: list[Any]) -> tuple[list[Task], int]:
    query = scoped(db, Task, ctx).where(*where)
    items = db.scalars(
        query.options(selectinload(Task.assignee), selectinload(Task.lead))
        .order_by(Task.due_at.asc(), Task.created_at, Task.id)
        .limit(LIST_CAP)
    ).all()
    return list(items), _count(db, query)


def _week_start(now: datetime, tz: str) -> datetime:
    today = timeutil.local_date(now, tz)
    return timeutil.start_of_local_day(today - timedelta(days=today.weekday()), tz)


def today(db: Session, ctx: "Ctx", scope: Literal["me", "team"], now: datetime) -> dict[str, Any]:
    if scope == "team" and not ctx.is_admin:
        raise AppError(403, "admin_only", "Only an admin can see the whole team's day.")
    tz = ctx.user.timezone
    settings = read_settings(ctx.workspace)
    mine = scope == "me"
    owned: ColumnElement[bool] = Lead.assigned_to_id == ctx.user.id if mine else true()
    task_owned: ColumnElement[bool] = Task.assignee_id == ctx.user.id if mine else true()
    live = Lead.archived_at.is_(None)
    is_open = Lead.status.in_(OPEN_STATUSES)
    last_touch = func.coalesce(Lead.last_activity_at, Lead.created_at)

    overdue, overdue_total = _task_list(db, ctx, [task_owned, task_service.due_clause("overdue", now, tz)])
    due_today, due_today_total = _task_list(db, ctx, [task_owned, task_service.due_clause("today", now, tz)])
    waiting, waiting_total = _lead_list(
        db, ctx, [live, owned, lead_service.view_clause("waiting", ctx, now)], [Lead.created_at.asc()]
    )
    triage, triage_total = _lead_list(
        db, ctx, [live, Lead.status == LeadStatus.new.value, Lead.assigned_to_id.is_(None)], [Lead.created_at.asc()]
    )
    cold, cold_total = _lead_list(db, ctx, [live, owned, lead_service.view_clause("stale", ctx, now)], [last_touch.asc()])
    no_step, no_step_total = _lead_list(
        db, ctx, [live, owned, lead_service.view_clause("no_next_step", ctx, now)], [last_touch.asc()]
    )

    won_this_month = lead_service.view_clause("won_this_month", ctx, now)
    kpi = db.execute(
        select(
            func.coalesce(func.sum(Lead.value_amount).filter(is_open), 0).label("open_value"),
            func.count().filter(Lead.created_at >= _week_start(now, tz)).label("new_this_week"),
            func.coalesce(func.sum(Lead.value_amount).filter(won_this_month), 0).label("won_value"),
        )
        .select_from(Lead)
        .where(Lead.workspace_id == ctx.workspace_id, live, owned)
    ).one()

    leads = waiting + triage + cold + no_step
    nexts = lead_service.next_tasks(db, ctx, list({lead.id for lead in leads}))
    sla = timedelta(hours=settings["response_sla_hours"])

    def lead_items(rows: list[Lead]) -> list[Any]:
        return [lead_out(lead, nexts.get(str(lead.id))) for lead in rows]

    def task_items(rows: list[Task]) -> list[Any]:
        return [task_out(task, now, tz) for task in rows]

    return {
        "kpis": {
            "open_pipeline_value": kpi.open_value,
            "new_this_week": int(kpi.new_this_week or 0),
            "won_this_month_value": kpi.won_value,
            "overdue_tasks": overdue_total,
            "currency": settings["currency"],
        },
        "overdue": task_items(overdue),
        "overdue_total": overdue_total,
        "due_today": task_items(due_today),
        "due_today_total": due_today_total,
        "waiting": [
            WaitingLeadOut(**lead_fields(lead, nexts.get(str(lead.id))),
                           sla_due_at=timeutil.aware(lead.created_at) + sla if lead.created_at else None)
            for lead in waiting
        ],
        "waiting_total": waiting_total,
        "triage": lead_items(triage),
        "triage_total": triage_total,
        "going_cold": lead_items(cold),
        "going_cold_total": cold_total,
        "no_next_step": lead_items(no_step),
        "no_next_step_total": no_step_total,
    }


def pipeline(db: Session, ctx: "Ctx", f: LeadFilters, offset: int = 0) -> list[dict[str, Any]]:
    """Board columns: the statuses in `f.status` (all when empty). `offset`
    applies to every returned column, so "load more" for one column is
    `?status=x&offset=50`."""
    now = timeutil.utcnow()
    picked = {LeadStatus(s).value for s in f.status}
    columns = [s for s in LEAD_STATUSES if not picked or s in picked]
    where = lead_service.filter_clauses(f.model_copy(update={"status": []}), ctx, now)

    totals = {
        row.status: (int(row.count), row.value_sum)
        for row in db.execute(
            select(Lead.status, func.count().label("count"),
                   func.coalesce(func.sum(Lead.value_amount), 0).label("value_sum"))
            .where(Lead.workspace_id == ctx.workspace_id, *where, Lead.status.in_(columns))
            .group_by(Lead.status)
        )
    }
    per_column = {
        column: db.scalars(
            scoped(db, Lead, ctx)
            .where(*where, Lead.status == column)
            .options(selectinload(Lead.assigned_to))
            .order_by(*lead_service.order_by(f.sort))
            .offset(offset)
            .limit(COLUMN_PAGE)
        ).all()
        if totals.get(column, (0, 0))[0] > offset else []
        for column in columns
    }
    nexts = lead_service.next_tasks(db, ctx, [lead.id for rows in per_column.values() for lead in rows])
    return [
        {
            "status": column,
            "count": totals.get(column, (0, 0))[0],
            "value_sum": totals.get(column, (0, 0))[1],
            "items": [lead_out(lead, nexts.get(str(lead.id))) for lead in per_column[column]],
        }
        for column in columns
    ]
