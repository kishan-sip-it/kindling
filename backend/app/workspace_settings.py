"""workspace_settings.py: workspace settings keys, defaults and validation (spec §3.2).

Settings live in workspaces.settings (jsonb). Missing keys read as defaults,
so old workspaces never need a data migration when a key is added.
"""

from __future__ import annotations

import copy
import re
from typing import Any

from app.errors import AppError

DEFAULTS: dict[str, Any] = {
    "currency": "INR",
    "stale_days": 7,
    "response_sla_hours": 4,
    "lost_reasons": ["No budget", "Went with a competitor", "No response", "Not a fit", "Bad timing"],
    "stage_label_mode": "themed",
    "members_can_export": False,
}

STAGE_LABEL_MODES = ("themed", "plain")
_CURRENCY = re.compile(r"^[A-Z]{3}$")
_INT_RANGES = {"stale_days": (1, 365), "response_sla_hours": (1, 168)}
MAX_LOST_REASONS = 20
MAX_LOST_REASON_LENGTH = 120  # leads.lost_reason is varchar(120)


def read_settings(ws: Any) -> dict[str, Any]:
    """Defaults overlaid with the stored values (unknown stored keys are ignored)."""
    stored = getattr(ws, "settings", None) or {}
    out = copy.deepcopy(DEFAULTS)
    for key in DEFAULTS:
        if key in stored:
            out[key] = copy.deepcopy(stored[key])
    return out


def _invalid(field: str, message: str) -> AppError:
    return AppError(422, "invalid_setting", message, field)


def _clean(key: str, value: Any) -> Any:
    if key == "currency":
        if not isinstance(value, str) or not _CURRENCY.match(value):
            raise _invalid(key, "Use a three-letter currency code, like INR or USD.")
        return value
    if key in _INT_RANGES:
        low, high = _INT_RANGES[key]
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise _invalid(key, f"Use a whole number from {low} to {high}.")
        return value
    if key == "lost_reasons":
        if not isinstance(value, list) or not 1 <= len(value) <= MAX_LOST_REASONS:
            raise _invalid(key, f"Keep between 1 and {MAX_LOST_REASONS} lost reasons.")
        cleaned = []
        for item in value:
            text = item.strip() if isinstance(item, str) else ""
            if not text or len(text) > MAX_LOST_REASON_LENGTH:
                raise _invalid(key, f"Each lost reason needs 1 to {MAX_LOST_REASON_LENGTH} characters.")
            cleaned.append(text)
        return cleaned
    if key == "stage_label_mode":
        if value not in STAGE_LABEL_MODES:
            raise _invalid(key, "Choose themed or plain stage names.")
        return value
    if key == "members_can_export":
        if not isinstance(value, bool):
            raise _invalid(key, "Choose on or off.")
        return value
    raise _invalid(key, "This setting does not exist.")


def validate_patch(patch: dict[str, Any]) -> dict[str, Any]:
    """Validated, cleaned copy of a settings patch; AppError(422, invalid_setting) on the first bad key."""
    if not isinstance(patch, dict):
        raise _invalid("settings", "Settings must be an object.")
    return {key: _clean(key, value) for key, value in patch.items()}
