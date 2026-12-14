"""passwords.py: bcrypt hashing and the password rules (spec §6.2.5).

bcrypt cost 12; cost 4 only when APP_ENV=test so the suite stays fast.
New passwords need at least 10 characters and must not be in the bundled
list of common passwords (common_passwords.txt, from SecLists, MIT).
"""

from __future__ import annotations

import re
import secrets
from functools import lru_cache
from pathlib import Path

import bcrypt

from app.config import get_settings

MIN_LENGTH = 10
# bcrypt only reads the first 72 bytes; bcrypt>=5 raises on longer input.
MAX_BYTES = 72

# Hashes of a random, discarded password. Login checks unknown emails
# against DUMMY_HASH, so they take as long as known ones (no user probing).
# Same cost as hash_password: 12, or 4 under APP_ENV=test.
_DUMMY_HASH_COST_12 = "$2b$12$DCmEeDqrSnS.cCWTqImWquU9RHayaPfkzjANSMkKi.apgejj20jxm"
_DUMMY_HASH_COST_4 = "$2b$04$.CtDQTvJYmDpZr6cWa5X2enhPCD02p7xhydHGLy.ZZ91Httx9jwUm"

_COMMON_FILE = Path(__file__).with_name("common_passwords.txt")
# "password123", "Basketball2024!": a common word with digits or symbols after it.
_TRAILING_JUNK = re.compile(r"[\d\W_]+$")
_MIN_BASE_LENGTH = 4

# 16 characters from an alphabet without look-alikes (0 O 1 l I).
_OTP_ALPHABET = "".join(c for c in "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789")
OTP_LENGTH = 16


def _rounds() -> int:
    return 4 if get_settings().app_env == "test" else 12


DUMMY_HASH = _DUMMY_HASH_COST_4 if _rounds() == 4 else _DUMMY_HASH_COST_12


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")
    if len(raw) > MAX_BYTES:
        raise ValueError("password is longer than 72 bytes; check password_problem() first")
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=_rounds())).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    # Truncate like bcrypt<5 did when the v1 hashes were made, instead of raising.
    raw = password.encode("utf-8")[:MAX_BYTES]
    try:
        return bcrypt.checkpw(raw, hashed.encode("utf-8"))
    except ValueError:  # malformed stored hash
        return False


@lru_cache(maxsize=1)
def _common_passwords() -> frozenset[str]:
    lines = _COMMON_FILE.read_text(encoding="utf-8").splitlines()
    return frozenset(line.strip() for line in lines if line.strip() and not line.startswith("#"))


def password_problem(password: str) -> str | None:
    """None when the password is acceptable, else "too_short", "too_long" or "too_common"."""
    if len(password) < MIN_LENGTH:
        return "too_short"
    if len(password.encode("utf-8")) > MAX_BYTES:
        return "too_long"
    common = _common_passwords()
    lowered = password.lower()
    if lowered in common:
        return "too_common"
    base = _TRAILING_JUNK.sub("", lowered)
    if len(base) >= _MIN_BASE_LENGTH and base in common:
        return "too_common"
    return None


PASSWORD_MESSAGES = {
    "too_short": f"Use at least {MIN_LENGTH} characters.",
    "too_long": f"Use at most {MAX_BYTES} characters.",
    "too_common": "That password is too common. Pick something less guessable.",
}


def one_time_password() -> str:
    return "".join(secrets.choice(_OTP_ALPHABET) for _ in range(OTP_LENGTH))
