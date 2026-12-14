"""Postgres fixed-window rate limits (spec §6.2.4, §6.2.11)."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from starlette.requests import Request

from app.errors import AppError
from app.security import ratelimit
from app.security.ratelimit import enforce, hit, ip_hash, make_key

NOW = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)


def test_hit_allows_limit_then_blocks(db):
    key = make_key("t", "allow")
    assert [hit(db, key, 3, 60, NOW + timedelta(seconds=i))[0] for i in range(3)] == [True, True, True]
    allowed, retry_after = hit(db, key, 3, 60, NOW + timedelta(seconds=10))
    assert allowed is False and retry_after == 50


def test_window_resets(db):
    key = make_key("t", "reset")
    hit(db, key, 1, 60, NOW)
    assert hit(db, key, 1, 60, NOW + timedelta(seconds=30))[0] is False
    assert hit(db, key, 1, 60, NOW + timedelta(seconds=60)) == (True, 0)
    assert hit(db, key, 1, 60, NOW + timedelta(seconds=61))[0] is False


def test_enforce_raises_429_with_retry_after(db):
    key = make_key("t", "enforce")
    enforce(db, key, 1, 900, NOW)
    with pytest.raises(AppError) as e:
        enforce(db, key, 1, 900, NOW + timedelta(seconds=100))
    assert e.value.status == 429 and e.value.code == "rate_limited"
    assert e.value.headers == {"Retry-After": "800"}


def test_scale_multiplies_limit(db, monkeypatch):
    monkeypatch.setattr(ratelimit, "get_settings", lambda: SimpleNamespace(rate_limit_scale=3))
    key = make_key("t", "scaled")
    assert [hit(db, key, 1, 60, NOW)[0] for _ in range(4)] == [True, True, True, False]


@pytest.mark.unit
def test_make_key_length():
    key = make_key("login_email", "f" * 64, "a" * 250 + "@x.in")
    assert key.startswith("login_email:") and len(key) <= 200
    assert make_key("s", "a", "b") != make_key("s", "a", "c")
    assert make_key("s", "x") == make_key("s", "x")


@pytest.mark.unit
@pytest.mark.parametrize(("env", "expected"), [("production", 1), ("preview", 1), ("test", 100), ("development", 100)])
def test_rate_limit_scale_only_in_test_and_development(monkeypatch, env, expected):
    from app.config import Settings

    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("RATE_LIMIT_SCALE", "100")
    assert Settings.load().rate_limit_scale == expected


def _request(headers: dict[str, str], client=("10.0.0.9", 1234)) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "method": "GET", "path": "/", "headers": raw, "client": client})


@pytest.mark.unit
def test_ip_hash_order_and_no_plain_ip():
    real = ip_hash(_request({"x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2"}))
    fwd = ip_hash(_request({"x-forwarded-for": "1.1.1.1, 3.3.3.3"}))
    host = ip_hash(_request({}, client=("1.1.1.1", 5)))
    assert real == fwd == host
    assert "1.1.1.1" not in real and len(real) == 64
    assert ip_hash(_request({"x-forwarded-for": "2.2.2.2"})) != real
