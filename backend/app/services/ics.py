"""services/ics.py: tasks as iCalendar (RFC 5545) text (spec §4.2, S7).

Pure rendering, no database. A date-only task becomes a VTODO due on its
local date in the assignee's timezone (DUE;VALUE=DATE); a timed task
becomes a 30-minute VEVENT in UTC. UIDs are `<task id>@kindling`, so a
calendar app updates an item in place when the task moves. Lines end in
CRLF and are folded at 75 octets.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Iterable

from app import timeutil
from app.models import DEFAULT_TIMEZONE, Task

EVENT_LENGTH = timedelta(minutes=30)
MAX_OCTETS = 75
PRODID = "-//Kindling//Sales Desk//EN"


def escape(value: str) -> str:
    """TEXT escaping (RFC 5545 §3.3.11)."""
    return (
        value.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "\\n")
    )


def fold(line: str) -> str:
    """Split a content line into chunks of at most 75 octets; every
    continuation starts with one space (RFC 5545 §3.1). Never splits a
    UTF-8 character."""
    out: list[str] = []
    current, size, limit = "", 0, MAX_OCTETS
    for char in line:
        width = len(char.encode("utf-8"))
        if size + width > limit:
            out.append(current)
            current, size, limit = " ", 1, MAX_OCTETS
        current += char
        size += width
    out.append(current)
    return "\r\n".join(out)


def _utc(dt: datetime) -> str:
    return timeutil.aware(dt).astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def _task_tz(task: Task) -> str:
    assignee = getattr(task, "assignee", None)
    return getattr(assignee, "timezone", None) or DEFAULT_TIMEZONE


def _component(task: Task, lead_names: dict[str, str], stamp: str) -> list[str]:
    summary = escape(task.title or "Task")
    lead_name = lead_names.get(str(task.lead_id)) if task.lead_id else None
    lines: list[str]
    if task.due_at is not None and task.due_has_time:
        start = timeutil.aware(task.due_at)
        lines = ["BEGIN:VEVENT", f"UID:{task.id}@kindling", f"DTSTAMP:{stamp}",
                 f"DTSTART:{_utc(start)}", f"DTEND:{_utc(start + EVENT_LENGTH)}", f"SUMMARY:{summary}"]
        end = "END:VEVENT"
    else:
        lines = ["BEGIN:VTODO", f"UID:{task.id}@kindling", f"DTSTAMP:{stamp}", f"SUMMARY:{summary}"]
        if task.due_at is not None:
            day = timeutil.local_date(task.due_at, _task_tz(task))
            lines.append(f"DUE;VALUE=DATE:{day.strftime('%Y%m%d')}")
        lines.append("STATUS:NEEDS-ACTION")
        end = "END:VTODO"
    if lead_name:
        lines.append(f"DESCRIPTION:{escape(f'Lead: {lead_name}')}")
    lines.append(f"CATEGORIES:{escape(task.kind or 'todo')}")
    lines.append(end)
    return lines


def render(tasks: Iterable[Task], lead_names: dict[str, str], now: datetime, cal_name: str) -> str:
    """A VCALENDAR with one component per task. `lead_names` maps a lead
    id (str) to the name shown in the item's description."""
    stamp = _utc(now)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:{PRODID}", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             f"X-WR-CALNAME:{escape(cal_name)}"]
    for task in tasks:
        lines.extend(_component(task, lead_names, stamp))
    lines.append("END:VCALENDAR")
    return "".join(fold(line) + "\r\n" for line in lines)
