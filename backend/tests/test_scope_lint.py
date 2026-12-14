"""No router queries a tenant model directly (spec §4.1): routers call
services or scoped(). This walks the AST of every module in app/routers."""

import ast
from pathlib import Path

import pytest

from app.scoping import TENANT_MODELS

BACKEND_DIR = Path(__file__).resolve().parents[1]

# Every tenant model of the spec, including ones later tasks add, so a new
# model is linted even before it joins TENANT_MODELS.
SPEC_TENANT_NAMES = {"User", "Lead", "Note", "ActivityLog", "Task", "Notification", "Tag", "SavedView", "AuditEvent"}
QUERY_CALLS = {"query", "select", "get", "update", "delete", "exists"}


def _root_name(node: ast.AST) -> str | None:
    while isinstance(node, ast.Attribute):
        node = node.value
    return node.id if isinstance(node, ast.Name) else None


def _call_name(func: ast.AST) -> str | None:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return None


def find_direct_tenant_queries(directory: Path) -> list[str]:
    if not directory.is_absolute():
        directory = BACKEND_DIR / directory
    names = SPEC_TENANT_NAMES | {m.__name__ for m in TENANT_MODELS}
    offenders = []
    for path in sorted(directory.rglob("*.py")):
        tree = ast.parse(path.read_text(), filename=str(path))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call) or _call_name(node.func) not in QUERY_CALLS:
                continue
            for arg in node.args:
                if _root_name(arg) in names:
                    offenders.append(f"{path.relative_to(directory)}:{node.lineno} {ast.unparse(node)[:80]}")
                    break
    return offenders


@pytest.mark.unit
def test_routers_never_query_tenant_models_directly():
    offenders = find_direct_tenant_queries(Path("app/routers"))
    assert offenders == []


@pytest.mark.unit
def test_lint_catches_direct_queries(tmp_path):
    (tmp_path / "bad.py").write_text(
        "def f(db):\n"
        "    db.query(User).all()\n"
        "    db.scalars(select(Lead.id))\n"
        "    db.get(Note, 1)\n"
        "    scoped(db, Lead, ctx)\n"
    )
    found = find_direct_tenant_queries(tmp_path)
    assert len(found) == 3
