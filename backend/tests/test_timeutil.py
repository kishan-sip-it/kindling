"""Time helpers for tasks: due buckets and snooze targets in a user's timezone (spec §4.2 Tasks)."""

from datetime import UTC, date, datetime

import pytest

from app.timeutil import due_bucket, end_of_local_day, snooze_target, utcnow


@pytest.mark.unit
def test_due_bucket_ist_boundaries():  # Review Focus 1
    due = end_of_local_day(date(2026, 3, 10), "Asia/Kolkata")
    assert due == datetime(2026, 3, 10, 18, 29, 59, tzinfo=UTC)
    assert due_bucket(due, False, None, datetime(2026, 3, 9, 19, 0, tzinfo=UTC), "Asia/Kolkata") == "today"
    assert due_bucket(due, False, None, datetime(2026, 3, 10, 18, 31, tzinfo=UTC), "Asia/Kolkata") == "overdue"
    assert due_bucket(None, False, None, datetime.now(UTC), "UTC") == "none"


@pytest.mark.unit
def test_snooze_next_monday():  # Wed 2026-03-11 10:00 IST → Mon 2026-03-16 end of day IST
    assert snooze_target("next_monday", None, datetime(2026, 3, 11, 4, 30, tzinfo=UTC), "Asia/Kolkata") == (
        end_of_local_day(date(2026, 3, 16), "Asia/Kolkata")
    )


@pytest.mark.unit
def test_due_bucket_week_later_done():
    now = datetime(2026, 3, 10, 6, 0, tzinfo=UTC)  # Tue 11:30 IST
    tz = "Asia/Kolkata"
    assert due_bucket(end_of_local_day(date(2026, 3, 11), tz), False, None, now, tz) == "week"
    assert due_bucket(end_of_local_day(date(2026, 3, 16), tz), False, None, now, tz) == "week"  # today + 6
    assert due_bucket(end_of_local_day(date(2026, 3, 17), tz), False, None, now, tz) == "later"
    assert due_bucket(datetime(2026, 3, 10, 5, 0, tzinfo=UTC), True, None, now, tz) == "overdue"
    assert due_bucket(datetime(2026, 3, 1, tzinfo=UTC), True, now, now, tz) == "done"
    assert due_bucket(None, False, now, now, tz) == "done"


@pytest.mark.unit
def test_bucket_follows_the_viewer_timezone():
    # 2026-03-10 20:00Z is still Mar 10 in UTC but already Mar 11 in IST.
    due = datetime(2026, 3, 10, 20, 0, tzinfo=UTC)
    now = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)
    assert due_bucket(due, True, None, now, "UTC") == "today"
    assert due_bucket(due, True, None, now, "Asia/Kolkata") == "week"


@pytest.mark.unit
def test_snooze_days_keep_time_and_never_land_in_the_past():
    tz = "Asia/Kolkata"
    now = datetime(2026, 3, 11, 4, 30, tzinfo=UTC)  # Wed 10:00 IST
    # No due date: end of the target day.
    assert snooze_target("1d", None, now, tz) == end_of_local_day(date(2026, 3, 12), tz)
    assert snooze_target("3d", None, now, tz) == end_of_local_day(date(2026, 3, 14), tz)
    # A future due date moves from itself, keeping its local time of day.
    future = datetime(2026, 3, 13, 9, 0, tzinfo=UTC)  # Fri 14:30 IST
    assert snooze_target("1d", future, now, tz) == datetime(2026, 3, 14, 9, 0, tzinfo=UTC)
    # An overdue one moves from today, keeping its time of day.
    overdue = datetime(2026, 3, 8, 4, 0, tzinfo=UTC)  # Sun 09:30 IST
    assert snooze_target("1d", overdue, now, tz) == datetime(2026, 3, 12, 4, 0, tzinfo=UTC)
    # Next Monday from a Monday is a week later.
    monday = datetime(2026, 3, 16, 4, 30, tzinfo=UTC)
    assert snooze_target("next_monday", None, monday, tz) == end_of_local_day(date(2026, 3, 23), tz)


@pytest.mark.unit
def test_unknown_timezone_falls_back_and_utcnow_is_aware():
    assert end_of_local_day(date(2026, 3, 10), "Not/AZone") == end_of_local_day(date(2026, 3, 10), "Asia/Kolkata")
    assert utcnow().tzinfo is not None
