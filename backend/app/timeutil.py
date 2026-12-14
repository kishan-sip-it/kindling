"""timeutil.py: clock and calendar helpers in a user's timezone (spec §4.2 Tasks).

Services read the clock through utcnow() (looked up on this module at call
time), so tests can freeze it with monkeypatch.setattr(timeutil, "utcnow", …).

A date-only task is due at 23:59:59 local time on its day in the
assignee's timezone (end_of_local_day). Buckets are always computed in the
viewer's timezone:
  done     done_at is set
  none     no due date
  overdue  due_at is before now
  today    due later today (local date of due_at == local today)
  week     due in the next 6 days after today (a rolling 7-day window, so
           "This week" is never empty on a Sunday)
  later    after that
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Literal, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.models import DEFAULT_TIMEZONE

Bucket = Literal["overdue", "today", "week", "later", "none", "done"]
SnoozePreset = Literal["1d", "3d", "next_monday"]

END_OF_DAY = time(23, 59, 59)
WEEK_DAYS = 6  # days after today that still count as "This week"
MONDAY = 0


def utcnow() -> datetime:
    return datetime.now(UTC)


def zone(tz: Optional[str]) -> ZoneInfo:
    """The named zone, or the default (Asia/Kolkata) for a missing or unknown name."""
    try:
        return ZoneInfo(tz or DEFAULT_TIMEZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(DEFAULT_TIMEZONE)


def aware(dt: datetime) -> datetime:
    """A naive datetime from the database or a client is UTC."""
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def local_date(dt: datetime, tz: str) -> date:
    return aware(dt).astimezone(zone(tz)).date()


def start_of_local_day(d: date, tz: str) -> datetime:
    """00:00:00 local on day d, as a UTC datetime."""
    return datetime.combine(d, time.min, tzinfo=zone(tz)).astimezone(UTC)


def end_of_local_day(d: date, tz: str) -> datetime:
    """23:59:59 local on day d, as a UTC datetime (the due time of a date-only task)."""
    return datetime.combine(d, END_OF_DAY, tzinfo=zone(tz)).astimezone(UTC)


def bucket_bounds(now: datetime, tz: str) -> tuple[datetime, datetime]:
    """(end of today, end of the 'This week' window), both UTC, for SQL filters."""
    today = local_date(now, tz)
    return end_of_local_day(today, tz), end_of_local_day(today + timedelta(days=WEEK_DAYS), tz)


def due_bucket(
    due_at: Optional[datetime], due_has_time: bool, done_at: Optional[datetime], now: datetime, tz: str
) -> Bucket:
    # due_has_time does not change the bucket: a date-only due_at is already
    # the end of its day, so "overdue" starts right after local midnight.
    if done_at is not None:
        return "done"
    if due_at is None:
        return "none"
    due_at, now = aware(due_at), aware(now)
    if due_at < now:
        return "overdue"
    end_today, end_week = bucket_bounds(now, tz)
    if due_at <= end_today:
        return "today"
    if due_at <= end_week:
        return "week"
    return "later"


def snooze_target(preset: SnoozePreset, current: Optional[datetime], now: datetime, tz: str) -> datetime:
    """New due time for a snooze.

    1d / 3d move the due date that many days on, counted from the due date
    if it is still ahead, else from today (a snooze never lands in the past).
    next_monday is the first Monday after today. The local time of day of the
    current due time is kept; without one the task is due at the end of the
    target day.
    """
    z = zone(tz)
    today = local_date(now, tz)
    current_local = aware(current).astimezone(z) if current is not None else None
    if preset == "next_monday":
        target = today + timedelta(days=(MONDAY - today.weekday() - 1) % 7 + 1)
    else:
        days = {"1d": 1, "3d": 3}[preset]
        anchor = max(current_local.date(), today) if current_local is not None else today
        target = anchor + timedelta(days=days)
    if current_local is None:
        return end_of_local_day(target, tz)
    return datetime.combine(target, current_local.timetz().replace(tzinfo=None), tzinfo=z).astimezone(UTC)
