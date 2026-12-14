"""ratelimit.py: fixed-window rate limits stored in Postgres (spec §6.2.4).

One row per key in rate_limits, updated with a single
INSERT ... ON CONFLICT DO UPDATE, so concurrent serverless instances share
the same counters. A key is "<scope>:<sha256 hex of the parts>", so it never
exceeds 200 characters whatever the email length. IP addresses are stored
only as HMAC-SHA256(secret, ip).

hit() commits at once: a request that fails afterwards (wrong password)
must still count.
"""

from __future__ import annotations

import hashlib
import hmac
import math
from datetime import datetime, timedelta

from sqlalchemy import delete, text
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.config import get_settings
from app.errors import AppError
from app.models import RateLimit

MAX_KEY_LENGTH = 200

_UPSERT = text(
    """
    INSERT INTO rate_limits (key, window_start, count) VALUES (:key, :now, 1)
    ON CONFLICT (key) DO UPDATE SET
        window_start = CASE WHEN rate_limits.window_start <= :cutoff THEN :now
                            ELSE rate_limits.window_start END,
        count = CASE WHEN rate_limits.window_start <= :cutoff THEN 1
                     ELSE rate_limits.count + 1 END
    RETURNING window_start, count
    """
)


def client_ip(request: Request) -> str:
    """x-real-ip, then the first hop of x-forwarded-for, then the socket peer."""
    real = (request.headers.get("x-real-ip") or "").strip()
    if real:
        return real
    forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "unknown"


def ip_hash(request: Request) -> str:
    secret = get_settings().jwt_secret_key.encode("utf-8")
    return hmac.new(secret, client_ip(request).encode("utf-8"), hashlib.sha256).hexdigest()


def make_key(scope: str, *parts: str) -> str:
    key = f"{scope}:" + hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()
    if len(key) > MAX_KEY_LENGTH:
        raise ValueError("rate limit scope is too long")
    return key


def _scaled(limit: int) -> int:
    return max(1, int(limit * get_settings().rate_limit_scale))


def hit(db: Session, key: str, limit: int, window_s: int, now: datetime) -> tuple[bool, int]:
    """Count one hit. Returns (allowed, retry_after seconds; 0 when allowed)."""
    cutoff = now - timedelta(seconds=window_s)
    window_start, count = db.execute(_UPSERT, {"key": key, "now": now, "cutoff": cutoff}).one()
    db.commit()
    if count <= _scaled(limit):
        return True, 0
    remaining = (window_start + timedelta(seconds=window_s) - now).total_seconds()
    return False, max(1, math.ceil(remaining))


def enforce(db: Session, key: str, limit: int, window_s: int, now: datetime) -> None:
    allowed, retry_after = hit(db, key, limit, window_s, now)
    if not allowed:
        minutes = max(1, math.ceil(retry_after / 60))
        raise AppError(
            429,
            "rate_limited",
            f"Too many tries. Wait {minutes} minute{'s' if minutes != 1 else ''} and try again.",
            headers={"Retry-After": str(retry_after)},
        )


def prune(db: Session, before: datetime) -> int:
    """Delete counters whose window started before `before` (daily cron). Never commits."""
    result = db.execute(delete(RateLimit).where(RateLimit.window_start < before))
    return int(result.rowcount or 0)
