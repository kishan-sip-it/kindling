"""services/text.py: small text helpers shared by schemas, services and import.

normalize_email: the one way an email is stored and compared (trim + lower).
phone_digits: what phone search and duplicate checks compare.
escape_like: user text inside a LIKE/ILIKE pattern (use with escape="\\").
"""

from __future__ import annotations

import re

_NON_DIGITS = re.compile(r"\D")


def normalize_email(s: str) -> str:
    return s.strip().lower() if isinstance(s, str) else s


def phone_digits(s: str | None) -> str:
    return _NON_DIGITS.sub("", s or "")


def escape_like(s: str) -> str:
    """Escape the LIKE wildcards % and _ and the escape character itself."""
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
