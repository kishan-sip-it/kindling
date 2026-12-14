"""services/form_tokens.py: the time trap of the public form (spec §4.2 Public).

GET /api/public/forms/{key} hands out "<unix_ms>.<hmac_hex16>": the issue
time in milliseconds and the first 16 hex characters of
HMAC-SHA256(key, unix_ms). The HMAC key is derived from JWT_SECRET_KEY with
a purpose label, so a form token can never pass as anything else.

The route drops (silently, 202) a submission whose token is invalid,
younger than 2.5 s (a bot filling the form at once) or older than 24 h.
"""

from __future__ import annotations

import hashlib
import hmac
from datetime import datetime
from typing import Optional

from app.config import get_settings

SIG_LENGTH = 16
MIN_AGE_MS = 2_500
MAX_AGE_MS = 24 * 60 * 60 * 1000
_PURPOSE = b"kindling-public-form-token-v1"


def _key() -> bytes:
    secret = get_settings().jwt_secret_key.encode("utf-8")
    return hmac.new(secret, _PURPOSE, hashlib.sha256).digest()


def _sign(ms: str) -> str:
    return hmac.new(_key(), ms.encode("ascii"), hashlib.sha256).hexdigest()[:SIG_LENGTH]


def _ms(now: datetime) -> int:
    return int(now.timestamp() * 1000)


def issue(now: datetime) -> str:
    ms = str(_ms(now))
    return f"{ms}.{_sign(ms)}"


def age_ms(token: str, now: datetime) -> Optional[int]:
    """Milliseconds since the token was issued, or None if it is malformed,
    forged or from the future."""
    if not isinstance(token, str) or token.count(".") != 1:
        return None
    ms, sig = token.split(".")
    if not (ms.isascii() and ms.isdigit() and sig.isascii()) or len(ms) > 15 or len(sig) != SIG_LENGTH:
        return None
    if not hmac.compare_digest(sig, _sign(ms)):
        return None
    age = _ms(now) - int(ms)
    return age if age >= 0 else None


def is_fresh(token: Optional[str], now: datetime) -> bool:
    """Valid, at least 2.5 s and at most 24 h old."""
    age = age_ms(token or "", now)
    return age is not None and MIN_AGE_MS <= age <= MAX_AGE_MS
