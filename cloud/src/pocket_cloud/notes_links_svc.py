from uuid import uuid4

from psycopg.rows import dict_row

from .auth import Identity
from .calendar_svc import list_events
from .errors import RpcError
from .notes_auth import (
    check_note_acl,
    load_agent_acl_rules,
    normalize_agent_id,
    note_allowed_by_rules,
    parse_limit,
    require_owner_auth,
)
from .notes_blocks import ACL_PERMS, ACL_SCOPES
from .notes_read_svc import (
    ENTITY_KINDS,
    LinkEdge,
    get_note,
    insert_entity_link,
    resolve_note_or_fail,
)
from .notes_store import fetch_note_by_ref
from .notes_svc import append_note, create_note
from .todo_svc import list_todos
from .validators import parse_iso_date, require_text

INVALID_ACL = "INVALID_ACL"
INVALID_LINK = "INVALID_LINK"
COMMENT_CTX_KEYS = (
    "comment_id",
    "note_id",
    "parent_comment_id",
    "anchor_kind",
    "block_id",
    "quote_exact",
    "proposal_id",
    "author",
    "body",
    "mentions",
)


def _has_scope(identity, scope: str) -> bool:
    return "*" in identity.scopes or scope in identity.scopes


async def set_note_acl(ctx, tx, identity, params: dict) -> dict:
    _ = ctx
    require_owner_auth(identity, params)
    agent_id = normalize_agent_id(
        require_text(
            params.get("agent_id"), "INVALID_AGENT", "agent_id is required"
        )
    )
    scope_kind = str(params.get("scope_kind", "note"))
    perm = str(params.get("permission", "read"))
    if scope_kind not in ACL_SCOPES or perm not in ACL_PERMS:
        raise RpcError(422, INVALID_ACL, "Invalid scope_kind or permission")
    raw_val = str(params.get("scope_value", "")).strip()
    scope_val = "" if scope_kind == "all" else raw_val
    if scope_kind != "all" and not scope_val:
        raise RpcError(422, INVALID_ACL, "scope_value is required")
    acl_id = f"acl_{uuid4().hex[:10]}"
    await tx.execute(
        """
        INSERT INTO note_acl (
            namespace, acl_id, agent_id, scope_kind, scope_value, permission
        ) VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (namespace, agent_id, scope_kind, scope_value)
        DO UPDATE SET permission = EXCLUDED.permission
        """,
        (identity.namespace, acl_id, agent_id, scope_kind, scope_val, perm),
    )
    return dict(
        agent_id=agent_id,
        scope_kind=scope_kind,
        scope_value=scope_val,
        permission=perm,
    )


async def delete_note_acl(ctx, tx, identity, params: dict) -> dict:
    _ = ctx
    require_owner_auth(identity, params)
    acl_id = require_text(
        params.get("acl_id"), INVALID_ACL, "acl_id is required"
    )
    cursor = await tx.execute(
        "DELETE FROM note_acl WHERE namespace = %s AND acl_id = %s "
        "RETURNING acl_id",
        (identity.namespace, acl_id),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, "ACL_NOT_FOUND", f"ACL rule not found: {acl_id}")
    return dict(acl_id=acl_id, deleted=True)


async def list_note_acl(ctx, conn, identity, params: dict) -> dict:
    _ = ctx
    require_owner_auth(identity, params)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT acl_id, agent_id, scope_kind, scope_value, permission
            FROM note_acl WHERE namespace = %s
            ORDER BY agent_id ASC, scope_kind ASC
            """,
            (identity.namespace,),
        )
        rows = await cur.fetchall()
    return dict(rules=[dict(row) for row in rows])


async def _check_link_note_access(
    ctx, conn, identity, *, target: tuple[str, str], perm: str
) -> None:
    if target[0] != "note":
        return
    note = await resolve_note_or_fail(ctx, conn, identity, target[1])
    await check_note_acl(conn, identity, note, perm)


async def link_entities(ctx, tx, identity, params: dict) -> dict:
    src = (
        require_text(params.get("src_kind"), INVALID_LINK, "src_kind"),
        require_text(params.get("src_id"), INVALID_LINK, "src_id"),
    )
    dst = (
        require_text(params.get("dst_kind"), INVALID_LINK, "dst_kind"),
        require_text(params.get("dst_id"), INVALID_LINK, "dst_id"),
    )
    await _check_link_note_access(ctx, tx, identity, target=src, perm="write")
    await _check_link_note_access(ctx, tx, identity, target=dst, perm="read")
    rel = str(params.get("relation", "related")).strip() or "related"
    await insert_entity_link(tx, LinkEdge(identity.namespace, src, dst, rel))
    return dict(
        src_kind=src[0],
        src_id=src[1],
        dst_kind=dst[0],
        dst_id=dst[1],
        relation=rel,
    )


async def unlink_entities(ctx, tx, identity, params: dict) -> dict:
    src = (
        require_text(params.get("src_kind"), INVALID_LINK, "src_kind"),
        require_text(params.get("src_id"), INVALID_LINK, "src_id"),
    )
    dst = (
        require_text(params.get("dst_kind"), INVALID_LINK, "dst_kind"),
        require_text(params.get("dst_id"), INVALID_LINK, "dst_id"),
    )
    await _check_link_note_access(ctx, tx, identity, target=src, perm="write")
    await tx.execute(
        """
        DELETE FROM entity_links
        WHERE namespace = %s AND src_kind = %s AND src_id = %s
          AND dst_kind = %s AND dst_id = %s
        """,
        (identity.namespace, src[0], src[1], dst[0], dst[1]),
    )
    return dict(deleted=True, src_id=src[1], dst_id=dst[1])


async def list_entity_links(ctx, conn, identity, params: dict) -> dict:
    kind = require_text(params.get("kind"), INVALID_LINK, "kind is required")
    if kind not in ENTITY_KINDS:
        raise RpcError(422, INVALID_LINK, "Invalid entity kind")
    eid = require_text(params.get("id"), INVALID_LINK, "id is required")
    await _check_link_note_access(
        ctx, conn, identity, target=(kind, eid), perm="read"
    )
    limit = parse_limit(params.get("limit"), default=100, maximum=200)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT src_kind, src_id, dst_kind, dst_id, relation
            FROM entity_links
            WHERE namespace = %s
              AND ((src_kind = %s AND src_id = %s)
                OR (dst_kind = %s AND dst_id = %s))
            ORDER BY created_at DESC LIMIT %s
            """,
            (identity.namespace, kind, eid, kind, eid, limit),
        )
        rows = await cur.fetchall()
    return dict(links=[dict(row) for row in rows])


async def _fetch_open_context_comments(conn, identity) -> list[dict]:
    rules = await load_agent_acl_rules(conn, identity)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT c.comment_id, c.note_id, c.parent_comment_id, c.anchor_kind,
                   c.block_id, c.quote_exact, c.proposal_id, c.author,
                   c.body, c.mentions, n.slug, n.collection, n.tags
            FROM note_comments c
            JOIN notes n
              ON n.namespace = c.namespace AND n.note_id = c.note_id
            WHERE c.namespace = %s AND c.status = 'open'
              AND n.deleted_at IS NULL
            ORDER BY c.created_at DESC LIMIT 200
            """,
            (identity.namespace,),
        )
        raw_cmts = await cur.fetchall()
    comments: list[dict] = []
    for row in raw_cmts:
        meta = dict(
            note_id=row["note_id"],
            slug=row["slug"],
            collection=row["collection"],
            tags=list(row["tags"] or []),
        )
        if note_allowed_by_rules(rules, meta, "read"):
            comments.append({k: row[k] for k in COMMENT_CTX_KEYS})
        if len(comments) >= 20:
            break
    return comments


async def get_today_context(ctx, conn, identity, params: dict) -> dict:
    raw_date = params.get("date")
    today_iso = (
        parse_iso_date(raw_date, "date").isoformat()
        if raw_date
        else ctx.clock().date().isoformat()
    )
    events = (
        (
            await list_events(
                ctx,
                conn,
                identity,
                dict(start_date=today_iso, end_date=today_iso),
            )
        )["events"]
        if _has_scope(identity, "event.read")
        else []
    )
    todos = (
        (await list_todos(ctx, conn, identity, dict()))["todos"]
        if _has_scope(identity, "todo.read")
        else []
    )
    try:
        record = await get_note(
            ctx, conn, identity, dict(ref=today_iso, view="outline")
        )
    except RpcError as exc:
        if exc.code != "NOTE_ACL_DENIED":
            raise
        record = None
    return dict(
        date=today_iso,
        events=events,
        todos=[t for t in todos if not t.get("done")],
        record_outline=record,
        open_comments=await _fetch_open_context_comments(conn, identity),
    )


async def attach_delivery_note(ctx, tx, row: dict, body: dict) -> str | None:
    note_id = body.get("note_id")
    create_spec = body.get("create_note")
    agent_id = normalize_agent_id(row.get("agent_id", "@agent"))
    identity = Identity(
        token_id=f"delivery:{row['todo_id']}",
        kind="agent",
        label=agent_id,
        scopes=["note.write"],
        source="agent",
        namespace=row["namespace"],
    )
    if isinstance(create_spec, dict):
        spec = dict(create_spec)
        spec.setdefault("author", agent_id)
        if str(spec.get("target", "doc")) in ("today", "record"):
            spec["ref"] = "today"
            created = await append_note(ctx, tx, identity, spec)
        else:
            spec.setdefault("title", f"{agent_id} Delivery Report")
            created = await create_note(ctx, tx, identity, spec)
        note_id = created["note"]["note_id"]
    if not isinstance(note_id, str) or not note_id.strip():
        return None
    clean_id = note_id.strip()
    existing = await fetch_note_by_ref(
        tx, namespace=identity.namespace, ref=clean_id, today=ctx.clock().date()
    )
    if existing is None:
        raise RpcError(404, "NOTE_NOT_FOUND", f"Note not found: {clean_id}")
    await check_note_acl(tx, identity, existing, "read")
    await insert_entity_link(
        tx,
        LinkEdge(
            identity.namespace,
            ("todo", row["todo_id"]),
            ("note", existing["note_id"]),
            "delivery_report",
        ),
    )
    return existing["note_id"]
