"""services/tag_service.py: tags and saved views (spec §4.2, §5).

Tags: anyone creates; admins rename, recolour and delete. Names are unique
per workspace case-insensitively (409 tag_exists; the unique index
ux_tags_ws_name_lower backs the check). Deleting a tag removes it from its
leads (ON DELETE CASCADE on lead_tags), never the leads.

Saved views: personal views are visible to their owner only; shared views
to everyone in the workspace, editable by admins. Only admins share.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Iterable

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import policies
from app.errors import AppError
from app.models import SavedView, Tag, lead_tags
from app.schemas.tags import TagCreate, TagUpdate, ViewCreate, ViewUpdate
from app.scoping import get_or_404, scoped

if TYPE_CHECKING:
    from app.deps import Ctx

IMPORT_TAG_COLOR = "stone"


def _admin_only(message: str) -> AppError:
    return AppError(403, "admin_only", message)


def _tag_exists() -> AppError:
    return AppError(409, "tag_exists", "A tag with this name already exists.", "name")


# --- tags ---------------------------------------------------------------------------

def find_tags_by_name(db: Session, ctx: "Ctx", names: Iterable[str]) -> dict[str, Tag]:
    """{lowercased name: tag} for the given names, in one query."""
    wanted = {n.strip().lower() for n in names if n and n.strip()}
    if not wanted:
        return {}
    rows = db.scalars(scoped(db, Tag, ctx).where(func.lower(Tag.name).in_(wanted)))
    return {t.name.lower(): t for t in rows}


def get_or_create_tag(db: Session, ctx: "Ctx", name: str, color: str = IMPORT_TAG_COLOR) -> Tag:
    """The workspace's tag with this name (any case), else a new one. Flushes,
    never commits (import and seeding call it inside their transaction)."""
    found = find_tags_by_name(db, ctx, [name]).get(name.strip().lower())
    if found is not None:
        return found
    tag = Tag(workspace_id=ctx.workspace_id, name=name.strip(), color=color)
    db.add(tag)
    db.flush()
    return tag


def list_tags(db: Session, ctx: "Ctx") -> list[dict[str, Any]]:
    """Every tag of the workspace by name, with how many leads carry it."""
    counts = (
        select(lead_tags.c.tag_id, func.count().label("n"))
        .group_by(lead_tags.c.tag_id)
        .subquery()
    )
    rows = db.execute(
        scoped(db, Tag, ctx)
        .add_columns(func.coalesce(counts.c.n, 0))
        .outerjoin(counts, counts.c.tag_id == Tag.id)
        .order_by(func.lower(Tag.name), Tag.id)
    ).all()
    return [{"id": t.id, "name": t.name, "color": t.color, "lead_count": int(n)} for t, n in rows]


def _commit_tag(db: Session, tag: Tag) -> Tag:
    try:
        db.commit()
    except IntegrityError:  # a concurrent request took the name first
        db.rollback()
        raise _tag_exists() from None
    db.refresh(tag)
    return tag


def _name_taken(db: Session, ctx: "Ctx", name: str, except_id: object = None) -> bool:
    query = scoped(db, Tag, ctx).where(func.lower(Tag.name) == name.lower())
    if except_id is not None:
        query = query.where(Tag.id != str(except_id))
    return db.scalars(query.limit(1)).first() is not None


def create_tag(db: Session, ctx: "Ctx", data: TagCreate) -> Tag:
    if not policies.can_create_tag(ctx.user):
        raise _admin_only("Only an admin can add tags.")
    if _name_taken(db, ctx, data.name):
        raise _tag_exists()
    tag = Tag(workspace_id=ctx.workspace_id, name=data.name, color=data.color)
    db.add(tag)
    return _commit_tag(db, tag)


def update_tag(db: Session, ctx: "Ctx", tag_id: object, data: TagUpdate) -> Tag:
    if not policies.can_manage_tags(ctx.user):
        raise _admin_only("Only an admin can rename or recolour tags.")
    tag = get_or_404(db, Tag, tag_id, ctx, "tag_not_found")
    if data.name is not None and data.name != tag.name:
        if _name_taken(db, ctx, data.name, except_id=tag.id):
            raise _tag_exists()
        tag.name = data.name
    if data.color is not None:
        tag.color = data.color
    return _commit_tag(db, tag)


def delete_tag(db: Session, ctx: "Ctx", tag_id: object) -> None:
    if not policies.can_manage_tags(ctx.user):
        raise _admin_only("Only an admin can delete tags.")
    tag = get_or_404(db, Tag, tag_id, ctx, "tag_not_found")
    db.delete(tag)
    db.commit()
    db.expire_all()  # loaded leads still list the deleted tag otherwise


# --- saved views ----------------------------------------------------------------------

def view_out(ctx: "Ctx", view: SavedView) -> dict[str, Any]:
    return {
        "id": view.id,
        "name": view.name,
        "query": view.query or {},
        "shared": view.shared,
        "position": view.position,
        "owner_id": view.owner_id,
        "is_mine": str(view.owner_id) == str(ctx.user.id),
        "can_edit": policies.can_edit_view(ctx.user, view),
        "created_at": view.created_at,
    }


def list_views(db: Session, ctx: "Ctx") -> list[SavedView]:
    """The caller's personal views and every shared view, by position."""
    return list(db.scalars(
        scoped(db, SavedView, ctx)
        .where((SavedView.shared.is_(True)) | (SavedView.owner_id == ctx.user.id))
        .order_by(SavedView.position, SavedView.created_at, SavedView.id)
    ))


def _visible_view(db: Session, ctx: "Ctx", view_id: object) -> SavedView:
    view = get_or_404(db, SavedView, view_id, ctx, "view_not_found")
    if not policies.can_see_view(ctx.user, view):
        # Someone else's personal view: indistinguishable from a missing one.
        raise AppError(404, "view_not_found", "This saved view does not exist or was deleted.")
    return view


def _require_edit(ctx: "Ctx", view: SavedView) -> None:
    if not policies.can_edit_view(ctx.user, view):
        raise _admin_only("Only an admin can change a shared view.")


def create_view(db: Session, ctx: "Ctx", data: ViewCreate) -> SavedView:
    if data.shared and not policies.can_share_view(ctx.user):
        raise _admin_only("Only an admin can share a view with the team.")
    view = SavedView(workspace_id=ctx.workspace_id, owner_id=ctx.user.id, name=data.name, query=data.query,
                     shared=data.shared, position=data.position)
    db.add(view)
    db.commit()
    db.refresh(view)
    return view


def update_view(db: Session, ctx: "Ctx", view_id: object, data: ViewUpdate) -> SavedView:
    view = _visible_view(db, ctx, view_id)
    _require_edit(ctx, view)
    if data.shared is not None and data.shared != view.shared and not policies.can_share_view(ctx.user):
        raise _admin_only("Only an admin can share a view with the team.")
    for field in ("name", "query", "shared", "position"):
        value = getattr(data, field)
        if field in data.model_fields_set and value is not None:
            setattr(view, field, value)
    db.commit()
    db.refresh(view)
    return view


def delete_view(db: Session, ctx: "Ctx", view_id: object) -> None:
    view = _visible_view(db, ctx, view_id)
    _require_edit(ctx, view)
    db.delete(view)
    db.commit()
