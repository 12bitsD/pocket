from dataclasses import dataclass

from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import (
    load_agent_acl_rules,
    note_allowed_by_rules,
    parse_limit,
)
from .notes_blocks import (
    SLUG_RE,
    markdown_to_blocks,
    normalize_block,
    normalize_blocks,
)
from .notes_dsl import compile_whiteboard_dsl, validate_html_canvas
from .notes_store import (
    check_note_acl,
    fetch_commit_blocks,
    fetch_note_by_ref,
    hydrate_blocks,
    parse_semantic_date,
    serialize_note_row,
)
from .notes_views import render_outline, render_read_markdown
from .validators import require_text

ENTITY_KINDS = frozenset({"note", "event", "todo", "delivery"})
RESERVED_SLUG_TAILS = frozenset({"comments", "append", "patch", "proposals"})
INVALID_REF = "INVALID_REF"
NOTE_NOT_FOUND = "NOTE_NOT_FOUND"


def resolve_author(identity, params: dict) -> str:
    raw = params.get("author")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    if identity.source == "agent" or identity.kind == "agent":
        label = identity.label
        return label if label.startswith("@") else f"@{label}"
    return "me"


def parse_tags(raw) -> list[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise RpcError(422, "INVALID_TAGS", "tags must be a list of strings")
    return list(dict.fromkeys(str(t).strip() for t in raw if str(t).strip()))


def parse_slug(raw) -> str | None:
    if raw is None or raw == "":
        return None
    slug = str(raw).strip().lower()
    tail = slug.rsplit("/", 1)[-1]
    if not SLUG_RE.fullmatch(slug) or tail in RESERVED_SLUG_TAILS:
        raise RpcError(422, "INVALID_SLUG", "slug format invalid")
    return slug


def _make_html_block(params: dict) -> dict:
    html = str(params["html"])
    validate_html_canvas(html)
    title = params.get("canvas_title") or params.get("title") or "HTML 画板"
    return normalize_block(
        dict(
            kind="html_canvas",
            width=params.get("width", "wide"),
            caption=params.get("caption", ""),
            summary=params.get("summary", ""),
            content=html,
            props=dict(
                title=title, isolated_theme=bool(params.get("isolated_theme"))
            ),
        )
    )


def _make_board_block(params: dict) -> dict:
    scene = compile_whiteboard_dsl(params["whiteboard_dsl"])
    return normalize_block(
        dict(
            kind="whiteboard",
            width=params.get("width", "wide"),
            caption=params.get("caption", ""),
            summary=params.get("summary", "Whiteboard diagram"),
            content=scene,
            props=dict(title=params.get("title", "白板")),
        )
    )


def build_incoming_blocks(params: dict) -> list[dict]:
    if params.get("blocks") is not None:
        return normalize_blocks(params["blocks"])
    if params.get("html") is not None:
        return [_make_html_block(params)]
    if params.get("whiteboard_dsl") is not None:
        return [_make_board_block(params)]
    md = str(params.get("markdown") or params.get("text") or "")
    return markdown_to_blocks(md) if md.strip() else []


@dataclass(frozen=True)
class LinkEdge:
    namespace: str
    src: tuple[str, str]
    dst: tuple[str, str]
    relation: str = "related"


async def insert_entity_link(tx, edge: LinkEdge) -> None:
    if edge.src[0] not in ENTITY_KINDS or edge.dst[0] not in ENTITY_KINDS:
        raise RpcError(422, "INVALID_LINK", "Invalid entity kind")
    await tx.execute(
        """
        INSERT INTO entity_links (
            namespace, src_kind, src_id, dst_kind, dst_id, relation
        ) VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT DO NOTHING
        """,
        (
            edge.namespace,
            edge.src[0],
            edge.src[1],
            edge.dst[0],
            edge.dst[1],
            edge.relation,
        ),
    )


async def resolve_note_or_fail(ctx, conn, identity, ref: str) -> dict:
    note = await fetch_note_by_ref(
        conn, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    if note is None:
        raise RpcError(
            404,
            NOTE_NOT_FOUND,
            f"Note not found: {ref}",
            hint="Use note.list or GET /v1/notes to inspect available notes.",
        )
    return note


async def list_notes(ctx, conn, identity, params: dict) -> dict:
    _ = ctx
    clauses = ["namespace = %s", "deleted_at IS NULL"]
    values: list = [identity.namespace]
    for key, sql_clause in (
        ("kind", "kind = %s"),
        ("collection", "collection = %s"),
        ("tag", "%s = ANY(tags)"),
    ):
        if params.get(key):
            clauses.append(sql_clause)
            values.append(str(params[key]))
    if params.get("q"):
        clauses.append("search_text ILIKE %s")
        values.append(f"%{str(params['q']).strip()}%")
    limit = parse_limit(params.get("limit"), default=50, maximum=200)
    rules = await load_agent_acl_rules(conn, identity)
    sql = (
        "SELECT * FROM notes WHERE "
        + " AND ".join(clauses)
        + " ORDER BY pinned DESC, updated_at DESC, note_id ASC"
    )
    if not rules:
        sql += " LIMIT %s"
        values.append(limit)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(values))
        rows = await cur.fetchall()
    notes = [serialize_note_row(row) for row in rows]
    if rules:
        notes = [n for n in notes if note_allowed_by_rules(rules, n, "read")]
        notes = notes[:limit]
    return dict(notes=notes)


def _format_note_view(
    note: dict, blocks: list[dict], *, view: str, block_id: str | None
) -> dict:
    if view == "outline":
        return render_outline(note, blocks)
    if view == "raw" and block_id:
        matched = [blk for blk in blocks if blk["id"] == block_id]
        if not matched:
            raise RpcError(404, "BLOCK_NOT_FOUND", f"Block {block_id} missing")
        return dict(note=note, block=matched[0])
    payload = dict(note=note, blocks=blocks)
    if view == "read":
        payload["markdown"] = render_read_markdown(note, blocks)
    return payload


def _empty_daily_record_view(sem_date, view: str) -> dict:
    empty = dict(
        note_id=f"rec_{sem_date.strftime('%Y%m%d')}",
        kind="record",
        slug=None,
        title=f"{sem_date.isoformat()} Record",
        anchor_date=sem_date.isoformat(),
        collection="",
        tags=[],
        summary="",
        head_commit_id=None,
        write_policy="direct",
        pinned=False,
        revision=0,
    )
    return _format_note_view(empty, [], view=view, block_id=None)


async def get_note(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    view = str(params.get("view", "read"))
    if view not in ("outline", "read", "raw", "blocks"):
        raise RpcError(422, "INVALID_VIEW", "view must be outline|read|raw")
    today = ctx.clock().date()
    note = await fetch_note_by_ref(
        conn, namespace=identity.namespace, ref=ref, today=today
    )
    if note is None:
        sem_date = parse_semantic_date(ref, today)
        if sem_date is None:
            raise RpcError(
                404,
                NOTE_NOT_FOUND,
                f"Note not found: {ref}",
                hint="Pass 'today', YYYY-MM-DD, note_id, or slug.",
            )
        return _empty_daily_record_view(sem_date, view)
    await check_note_acl(conn, identity, note, "read")
    explicit_commit = params.get("commit_id")
    raw_blocks = await fetch_commit_blocks(
        conn,
        identity.namespace,
        explicit_commit or note["head_commit_id"],
        note_id=note["note_id"],
        strict=bool(explicit_commit),
    )
    block_id = params.get("block_id")
    blocks = (
        await hydrate_blocks(
            conn, identity.namespace, raw_blocks, block_id=block_id
        )
        if view in ("raw", "blocks")
        else raw_blocks
    )
    return _format_note_view(note, blocks, view=view, block_id=block_id)
