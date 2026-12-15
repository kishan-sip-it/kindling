"""services/csv_io.py: CSV export of leads (spec §4.2 export, §6.2).

Every cell is formula-escaped: text starting with = + - @ tab or carriage
return gets a leading apostrophe, so Excel and Sheets show it as text
instead of running it (CSV injection). The stream starts with a UTF-8 BOM so
Excel opens Indian names and the ₹ sign correctly.
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Iterable, Iterator

BOM = "﻿"
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
EXPORT_COLUMNS = (
    "name", "email", "phone", "company", "company_size", "stage", "value", "currency", "owner", "source",
    "utm_source", "utm_medium", "utm_campaign", "tags", "created_at", "last_activity_at",
)
ROWS_PER_CHUNK = 200


def escape_cell(v: object) -> str:
    """The cell's text, with a leading ' when a spreadsheet would read it as a formula."""
    if v is None:
        return ""
    if isinstance(v, Decimal):
        text = f"{v:.2f}"
    elif isinstance(v, (datetime, date)):
        text = v.isoformat()
    else:
        text = str(v)
    return "'" + text if text.startswith(FORMULA_PREFIXES) else text


def _row(lead: Any, currency: str) -> list[str]:
    owner = getattr(lead, "assigned_to", None)
    tags = sorted((t.name for t in (lead.tags or [])), key=str.lower)
    values: dict[str, object] = {
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
        "company": lead.company,
        "company_size": lead.company_size,
        "stage": lead.status,
        "value": lead.value_amount,
        "currency": (lead.currency or currency) if lead.value_amount is not None else lead.currency,
        "owner": owner.full_name if owner is not None else None,
        "source": lead.source,
        "utm_source": lead.utm_source,
        "utm_medium": lead.utm_medium,
        "utm_campaign": lead.utm_campaign,
        "tags": "; ".join(tags),
        "created_at": lead.created_at,
        "last_activity_at": lead.last_activity_at,
    }
    return [escape_cell(values[column]) for column in EXPORT_COLUMNS]


def export_stream(rows: Iterable[Any], currency: str) -> Iterator[str]:
    """CSV text in chunks of ROWS_PER_CHUNK leads; the first chunk starts
    with the BOM and the header row."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    buffer.write(BOM)
    writer.writerow(EXPORT_COLUMNS)
    pending = 0
    for lead in rows:
        writer.writerow(_row(lead, currency))
        pending += 1
        if pending >= ROWS_PER_CHUNK:
            yield buffer.getvalue()
            buffer.seek(0)
            buffer.truncate(0)
            pending = 0
    yield buffer.getvalue()
