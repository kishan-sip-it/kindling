"""services/import_service.py: one batch of the CSV import wizard (spec §4.2, §7.11).

The wizard parses the file in the browser and sends up to 250 rows per
request with a {column: field} mapping. Each row comes back as created,
updated, duplicate or error (with error codes), in input order. A dry run
checks everything and writes nothing; a real run writes the batch in one
transaction.

Rules per row:
- email is required and must be valid (email_required / email_invalid);
  it is trimmed and lowercased, so "  PRIYA@example.com" matches an
  existing priya@example.com (Review Focus 2). name is required.
- a duplicate is a lead of the workspace with the same email, or an
  earlier row of the same batch. on_duplicate=skip reports it;
  on_duplicate=update fills only the existing lead's empty fields.
- value_amount accepts "₹2,40,000", "240000.50" (value_invalid,
  value_out_of_range); owner_email must be an active person of the
  workspace (owner_not_found); tags is a ";" or "," separated list
  (missing tags are created); an unknown source becomes "other", none
  becomes "import".
Created and updated leads get the tag import-YYYY-MM-DD (the importer's
local date), created by the first real batch and reused by later ones.
In a demo sandbox the batch may not pass 250 imported rows or 500 leads in
total (409 demo_limit).
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import TYPE_CHECKING, Any, Optional

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import policies, timeutil
from app.deps import enforce_sandbox_cap
from app.errors import AppError
from app.models import LEAD_SOURCES, ActivityLog, Lead, LeadStatus, Tag, User
from app.schemas.common import Email
from app.schemas.leads import MAX_VALUE
from app.scoping import scoped
from app.services import tag_service
from app.services.activity_service import log_activity
from app.services.demo_seed import SANDBOX_CAPS
from app.services.text import normalize_email
from app.workspace_settings import read_settings

if TYPE_CHECKING:
    from app.deps import Ctx

_EMAIL = TypeAdapter(Email)
MAX_LENGTHS = {"name": 255, "phone": 50, "company": 255, "company_size": 50, "message": 5000}
FILLABLE = ("name", "phone", "company", "company_size", "value_amount", "message")
MAX_TAG_LENGTH = 40
_TAG_SPLIT = re.compile(r"[;,]")
_MONEY_JUNK = re.compile(r"[\s,₹$€£]|^(?:rs\.?|inr)", re.IGNORECASE)


@dataclass
class _Row:
    index: int
    values: dict[str, Any] = field(default_factory=dict)
    tag_names: list[str] = field(default_factory=list)
    owner: Optional[User] = None
    errors: list[str] = field(default_factory=list)
    status: str = "created"
    lead: Optional[Lead] = None


def _clean(raw: Optional[str]) -> str:
    return (raw or "").strip()


def _money(text: str) -> tuple[Optional[Decimal], Optional[str]]:
    if not text:
        return None, None
    try:
        value = Decimal(_MONEY_JUNK.sub("", text))
    except InvalidOperation:
        return None, "value_invalid"
    if not value.is_finite():
        return None, "value_invalid"
    if not Decimal(0) <= value <= MAX_VALUE:
        return None, "value_out_of_range"
    return value.quantize(Decimal("0.01")), None


def _parse_row(index: int, raw: dict[str, Optional[str]], mapping: dict[str, str],
               owners: dict[str, User]) -> _Row:
    row = _Row(index)
    cells = {target: _clean(raw.get(column)) for column, target in mapping.items()}

    name = cells.get("name", "")
    if not name:
        row.errors.append("name_required")
    email = normalize_email(cells.get("email", ""))
    if not email:
        row.errors.append("email_required")
    else:
        try:
            email = _EMAIL.validate_python(email)
        except ValidationError:
            row.errors.append("email_invalid")
    row.values = {"name": name, "email": email}

    for key, limit in MAX_LENGTHS.items():
        text = cells.get(key, "") if key != "name" else name
        if len(text) > limit:
            row.errors.append(f"{key}_too_long")
        elif key != "name":
            row.values[key] = text or None

    value, error = _money(cells.get("value_amount", ""))
    if error:
        row.errors.append(error)
    row.values["value_amount"] = value

    source = cells.get("source", "").lower()
    row.values["source"] = source if source in LEAD_SOURCES else ("other" if source else "import")

    names = [n.strip() for n in _TAG_SPLIT.split(cells.get("tags", "")) if n.strip()]
    if any(len(n) > MAX_TAG_LENGTH for n in names):
        row.errors.append("tag_too_long")
    row.tag_names = list({n.lower(): n for n in names}.values())

    owner_email = normalize_email(cells.get("owner_email", ""))
    if owner_email:
        row.owner = owners.get(owner_email)
        if row.owner is None:
            row.errors.append("owner_not_found")
    if row.errors:
        row.status = "error"
    return row


def _owners(db: Session, ctx: "Ctx", rows: list[dict[str, Optional[str]]], mapping: dict[str, str]) -> dict[str, User]:
    column = next((c for c, t in mapping.items() if t == "owner_email"), None)
    if column is None:
        return {}
    emails = {normalize_email(_clean(r.get(column))) for r in rows} - {""}
    if not emails:
        return {}
    people = db.scalars(scoped(db, User, ctx).where(func.lower(User.email).in_(emails), User.is_active))
    return {u.email.lower(): u for u in people}


def _existing(db: Session, ctx: "Ctx", emails: set[str]) -> dict[str, Lead]:
    """{email: oldest lead with it} among the workspace's leads (archived too)."""
    if not emails:
        return {}
    found: dict[str, Lead] = {}
    for lead in db.scalars(
        scoped(db, Lead, ctx).where(func.lower(Lead.email).in_(emails)).order_by(Lead.created_at, Lead.id)
    ):
        found.setdefault(normalize_email(lead.email), lead)
    return found


def _fill_empty(lead: Lead, row: _Row) -> dict[str, list[Any]]:
    changes: dict[str, list[Any]] = {}
    for key in FILLABLE:
        new = row.values.get(key)
        if new in (None, "") or getattr(lead, key) not in (None, ""):
            continue
        changes[key] = [None, f"{new:.2f}" if isinstance(new, Decimal) else new]
        setattr(lead, key, new)
    if row.owner is not None and lead.assigned_to_id is None:
        changes["assigned_to_id"] = [None, str(row.owner.id)]
        lead.assigned_to_id = row.owner.id
    return changes


def _imported_so_far(db: Session, ctx: "Ctx") -> int:
    query = scoped(db, ActivityLog, ctx).where(ActivityLog.action == "imported")
    return int(db.scalar(query.with_only_columns(func.count())) or 0)


def _lead_total(db: Session, ctx: "Ctx") -> int:
    return int(db.scalar(scoped(db, Lead, ctx).with_only_columns(func.count())) or 0)


def _check_sandbox_caps(db: Session, ctx: "Ctx", new_leads: int) -> None:
    """Adding `new_leads` may not pass the sandbox's import or lead cap."""
    if not ctx.workspace.is_demo or new_leads == 0:
        return
    if _imported_so_far(db, ctx) + new_leads > SANDBOX_CAPS["import_rows"]:
        enforce_sandbox_cap(ctx, "import_rows", SANDBOX_CAPS["import_rows"])
    if _lead_total(db, ctx) + new_leads > SANDBOX_CAPS["leads"]:
        enforce_sandbox_cap(ctx, "leads", SANDBOX_CAPS["leads"])


def run(db: Session, ctx: "Ctx", rows: list[dict[str, Optional[str]]], mapping: dict[str, str],
        on_duplicate: str, dry_run: bool) -> dict[str, Any]:
    """Check (and unless dry_run, write) one batch. Returns
    {results: [{row, status, errors, lead_id}], tag: {id, name} | None}."""
    if not policies.can_import(ctx.user):
        raise AppError(403, "admin_only", "Only an admin can import leads.")
    owners = _owners(db, ctx, rows, mapping)
    parsed = [_parse_row(i, raw, mapping, owners) for i, raw in enumerate(rows)]

    valid = [r for r in parsed if r.status != "error"]
    existing = _existing(db, ctx, {r.values["email"] for r in valid})
    seen: set[str] = set()
    for row in valid:
        email = row.values["email"]
        if email in existing:
            row.lead = existing[email]
            row.status = "updated" if on_duplicate == "update" else "duplicate"
        elif email in seen:
            row.status = "duplicate"
        seen.add(email)

    to_create = [r for r in parsed if r.status == "created"]
    tag: Optional[Tag] = None
    if not dry_run:
        _check_sandbox_caps(db, ctx, len(to_create))
        try:
            tag = _write(db, ctx, parsed)
            db.commit()
        except Exception:
            db.rollback()
            raise
    results = [
        {"row": r.index, "status": r.status, "errors": r.errors, "lead_id": r.lead.id if r.lead else None}
        for r in parsed
    ]
    return {"results": results, "tag": {"id": tag.id, "name": tag.name} if tag else None}


def _write(db: Session, ctx: "Ctx", parsed: list[_Row]) -> Optional[Tag]:
    """Write created and updated rows with their tags and activity rows.
    Flushes, never commits. Returns the batch tag (None when nothing was written
    and no tag exists yet)."""
    now = timeutil.utcnow()
    batch_name = f"import-{timeutil.local_date(now, ctx.user.timezone).isoformat()}"
    writes = [r for r in parsed if r.status in ("created", "updated")]
    if not writes:
        return tag_service.find_tags_by_name(db, ctx, [batch_name]).get(batch_name)

    batch_tag = tag_service.get_or_create_tag(db, ctx, batch_name)
    wanted = {n for r in writes for n in r.tag_names}
    tags = tag_service.find_tags_by_name(db, ctx, wanted)
    for name in sorted(wanted, key=str.lower):
        if name.lower() not in tags:
            tags[name.lower()] = tag_service.get_or_create_tag(db, ctx, name)
    currency = read_settings(ctx.workspace)["currency"]

    for row in writes:
        row_tags = [batch_tag, *(tags[n.lower()] for n in row.tag_names)]
        row_tags = list({str(t.id): t for t in row_tags}.values())
        if row.status == "created":
            v = row.values
            # id set here (not at flush) so 250 rows need no flush each; tags
            # set in the constructor so no lazy load runs for a new lead.
            lead = Lead(
                id=uuid.uuid4(), workspace_id=ctx.workspace_id, name=v["name"], email=v["email"],
                phone=v.get("phone"), company=v.get("company"), company_size=v.get("company_size"),
                message=v.get("message"), source=v["source"], status=LeadStatus.new.value,
                assigned_to_id=row.owner.id if row.owner else None, created_by_id=ctx.user.id,
                value_amount=v["value_amount"], currency=currency if v["value_amount"] is not None else None,
                stage_changed_at=now, last_activity_at=now, created_at=now, updated_at=now, tags=row_tags,
            )
            db.add(lead)
            row.lead = lead
            log_activity(db, lead=lead, action="imported", actor_id=ctx.user.id, detail="Imported from CSV",
                         meta={"tag": batch_name, "row": row.index})
            continue
        lead = row.lead
        assert lead is not None
        changes = _fill_empty(lead, row)
        if "value_amount" in changes:
            lead.currency = currency
        if changes:
            lead.updated_at = now
            log_activity(db, lead=lead, action="updated", actor_id=ctx.user.id, detail="Updated from CSV",
                         meta={"changes": changes, "tag": batch_name})
        for tag in row_tags:
            if all(str(t.id) != str(tag.id) for t in lead.tags):
                lead.tags.append(tag)
    db.flush()
    return batch_tag
