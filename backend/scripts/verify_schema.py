#!/usr/bin/env python
"""Compare a live database with the v1 baseline before `alembic stamp 0001_baseline`.

    python scripts/verify_schema.py --url "$DATABASE_URL_UNPOOLED"
    python scripts/verify_schema.py            # same, URL read from the environment

Exit 0: tables, columns (type, nullability), enum labels and indexes in schema
public equal EXPECTED_V1. Exit 1: prints every difference; do not stamp.
Exit 2: could not connect or read the schema. Read-only; never prints the URL.

Ignored: the alembic_version table and column defaults. Extra tables, columns,
enum types or indexes count as differences.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

from app.db_base import normalize_db_url  # noqa: E402

_ID = ("character(36)", False)
_TS = ("timestamp without time zone", True)

# The v1 schema exactly as Base.metadata.create_all built it (models.py at 6930945).
EXPECTED_V1: dict = {
    "tables": {
        "users": {
            "id": _ID,
            "email": ("character varying(255)", False),
            "full_name": ("character varying(255)", False),
            "hashed_password": ("character varying(255)", False),
            "role": ("userrole", False),
            "is_active": ("boolean", False),
            "created_at": _TS,
        },
        "leads": {
            "id": _ID,
            "name": ("character varying(255)", False),
            "email": ("character varying(255)", False),
            "phone": ("character varying(50)", True),
            "company": ("character varying(255)", True),
            "company_size": ("character varying(50)", True),
            "message": ("text", True),
            "source": ("character varying(100)", True),
            "status": ("leadstatus", False),
            "assigned_to_id": ("character(36)", True),
            "created_at": _TS,
            "updated_at": _TS,
        },
        "notes": {
            "id": _ID,
            "lead_id": ("character(36)", False),
            "author_id": ("character(36)", False),
            "content": ("text", False),
            "created_at": _TS,
        },
        "activity_log": {
            "id": _ID,
            "lead_id": ("character(36)", False),
            "actor_id": ("character(36)", True),
            "action": ("character varying(100)", False),
            "detail": ("text", True),
            "created_at": _TS,
        },
    },
    "enums": {
        "leadstatus": ["new", "contacted", "qualified", "won", "lost"],
        "userrole": ["admin", "member"],
    },
    # index name -> (table, unique)
    "indexes": {
        "users_pkey": ("users", True),
        "ix_users_email": ("users", True),
        "leads_pkey": ("leads", True),
        "ix_leads_email": ("leads", False),
        "ix_leads_status": ("leads", False),
        "notes_pkey": ("notes", True),
        "activity_log_pkey": ("activity_log", True),
    },
}

IGNORED_TABLES = {"alembic_version"}

_COLUMNS_SQL = """
SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
"""

_TABLES_SQL = """
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
"""

_ENUMS_SQL = """
SELECT t.typname, e.enumlabel
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder
"""

_INDEXES_SQL = """
SELECT i.relname, t.relname, ix.indisunique
FROM pg_index ix
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
"""


def read_schema(url: str) -> dict:
    engine = create_engine(normalize_db_url(url), poolclass=NullPool)
    try:
        with engine.connect() as conn:
            tables: dict[str, dict[str, tuple[str, bool]]] = {
                name: {} for (name,) in conn.execute(text(_TABLES_SQL)) if name not in IGNORED_TABLES
            }
            for table, column, type_, nullable in conn.execute(text(_COLUMNS_SQL)):
                if table in tables:
                    tables[table][column] = (type_, bool(nullable))
            enums: dict[str, list[str]] = {}
            for name, label in conn.execute(text(_ENUMS_SQL)):
                enums.setdefault(name, []).append(label)
            indexes = {
                name: (table, bool(unique))
                for name, table, unique in conn.execute(text(_INDEXES_SQL))
                if table not in IGNORED_TABLES
            }
    finally:
        engine.dispose()
    return {"tables": tables, "enums": enums, "indexes": indexes}


def _fmt(col: tuple[str, bool]) -> str:
    return f"{col[0]} {'NULL' if col[1] else 'NOT NULL'}"


def diff_schema(expected: dict, actual: dict) -> list[str]:
    out: list[str] = []
    exp_t, act_t = expected["tables"], actual["tables"]
    for table in sorted(exp_t.keys() - act_t.keys()):
        out.append(f"missing table {table}")
    for table in sorted(act_t.keys() - exp_t.keys()):
        out.append(f"extra table {table}")
    for table in sorted(exp_t.keys() & act_t.keys()):
        exp_c, act_c = exp_t[table], act_t[table]
        for col in sorted(exp_c.keys() - act_c.keys()):
            out.append(f"missing column {table}.{col} ({_fmt(exp_c[col])})")
        for col in sorted(act_c.keys() - exp_c.keys()):
            out.append(f"extra column {table}.{col} ({_fmt(act_c[col])})")
        for col in sorted(exp_c.keys() & act_c.keys()):
            if exp_c[col] != act_c[col]:
                out.append(f"column {table}.{col}: expected {_fmt(exp_c[col])}, found {_fmt(act_c[col])}")

    exp_e, act_e = expected["enums"], actual["enums"]
    for name in sorted(exp_e.keys() - act_e.keys()):
        out.append(f"missing enum type {name}")
    for name in sorted(act_e.keys() - exp_e.keys()):
        out.append(f"extra enum type {name} {act_e[name]}")
    for name in sorted(exp_e.keys() & act_e.keys()):
        if exp_e[name] != act_e[name]:
            out.append(f"enum {name}: expected {exp_e[name]}, found {act_e[name]}")

    exp_i, act_i = expected["indexes"], actual["indexes"]
    for name in sorted(exp_i.keys() - act_i.keys()):
        out.append(f"missing index {name} on {exp_i[name][0]}")
    for name in sorted(act_i.keys() - exp_i.keys()):
        out.append(f"extra index {name} on {act_i[name][0]}")
    for name in sorted(exp_i.keys() & act_i.keys()):
        if exp_i[name] != act_i[name]:
            e, a = exp_i[name], act_i[name]
            out.append(
                f"index {name}: expected on {e[0]} {'unique' if e[1] else 'non-unique'}, "
                f"found on {a[0]} {'unique' if a[1] else 'non-unique'}"
            )
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Compare a live database with the Kindling v1 baseline schema.")
    parser.add_argument("--url", help="database URL (default: DATABASE_URL_UNPOOLED, then DATABASE_URL)")
    args = parser.parse_args(argv)

    url = args.url or os.getenv("DATABASE_URL_UNPOOLED") or os.getenv("DATABASE_URL")
    if not url:
        print("No database URL: pass --url or set DATABASE_URL_UNPOOLED / DATABASE_URL.", file=sys.stderr)
        return 2
    try:
        actual = read_schema(url)
    except Exception as exc:  # report the failure without echoing the URL
        print(f"Could not read the schema: {type(exc).__name__}", file=sys.stderr)
        return 2

    differences = diff_schema(EXPECTED_V1, actual)
    if differences:
        print(f"Schema differs from the v1 baseline ({len(differences)} difference(s)). Do not stamp.")
        for line in differences:
            print(f"  - {line}")
        return 1
    print("Schema matches the v1 baseline. Safe to run: alembic stamp 0001_baseline")
    return 0


if __name__ == "__main__":
    sys.exit(main())
