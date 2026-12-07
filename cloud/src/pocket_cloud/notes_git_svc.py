from uuid import uuid4

from psycopg.rows import dict_row

from .auth import Identity
from .calendar_svc import list_events
from .errors import RpcError
from .notes_auth import (
    load_agent_acl_rules,
    normalize_agent_id,
    note_allowed_by_rules,
    parse_limit,
    require_owner_auth,
)
from .notes_blocks import ACL_PERMS, ACL_SCOPES
from .notes_diff import diff_blocks
from .notes_store import (
    CommitRequest,
    check_note_acl,
    commit_note_blocks,
    enforce_write_policy,
    fetch_commit_blocks,
    fetch_note_by_ref,
    lock_note_for_update,
)
from .notes_read_svc import (
    LinkEdge,
    get_note,
    insert_entity_link,
    resolve_author,
    resolve_note_or_fail,
)
from .notes_svc import append_note, create_note
from .todo_svc import list_todos
from .validators import parse_iso_date, require_text

INVALID_REF = "INVALID_REF"
INVALID_LINK = "INVALID_LINK"


def _has_scope(identity, scope: str) -> bool:
    return "*" in identity.scopes or scope in identity.scopes


async def list_note_history(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await resolve_note_or_fail(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    limit = parse_limit(params.get("limit"), default=30, maximum=100)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT commit_id, parent_commit_id, author, source,
                   message, milestone_tag, jsonb_array_length(blocks_tree)
                   AS block_count, created_at
            FROM note_commits
            WHERE namespace = %s AND note_id = %s
            ORDER BY created_at DESC, commit_id DESC
            LIMIT %s
            """,
            (identity.namespace, note["note_id"], limit),
        )
        rows = await cur.fetchall()
    return dict(
        note_id=note["note_id"],
        commits=[
            {
                **row,
                "block_count": int(row["block_count"]),
                "created_at": row["created_at"].isoformat(),
            }
            for row in rows
        ],
    )


async def _resolve_parent_commit(
    conn, *, namespace: str, note_id: str, to_id: str, strict: bool
) -> str | None:
    cursor = await conn.execute(
        """
        SELECT parent_commit_id FROM note_commits
        WHERE namespace = %s AND note_id = %s AND commit_id = %s
        """,
        (namespace, note_id, to_id),
    )
    row = await cursor.fetchone()
    if row is None and strict:
        raise RpcError(404, "COMMIT_NOT_FOUND", f"Commit not found: {to_id}")
    return row[0] if row else None


async def diff_note_commits(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await resolve_note_or_fail(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    nid = note["note_id"]
    to_id = params.get("to_commit_id") or note["head_commit_id"]
    from_id = params.get("from_commit_id")
    if not from_id and to_id:
        from_id = await _resolve_parent_commit(
            conn,
            namespace=identity.namespace,
            note_id=nid,
            to_id=to_id,
            strict=bool(params.get("to_commit_id")),
        )
    old_blocks = await fetch_commit_blocks(
        conn,
        identity.namespace,
        from_id,
        note_id=nid,
        strict=bool(params.get("from_commit_id")),
    )
    new_blocks = await fetch_commit_blocks(
        conn,
        identity.namespace,
        to_id,
        note_id=nid,
        strict=bool(params.get("to_commit_id")),
    )
    return dict(
        note_id=nid,
        from_commit_id=from_id,
        to_commit_id=to_id,
        changes=diff_blocks(old_blocks, new_blocks),
    )


async def revert_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    target = require_text(
        params.get("commit_id"), "INVALID_COMMIT", "commit_id is required"
    )
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )
    await check_note_acl(tx, identity, note, "write")
    enforce_write_policy(identity, note, params)
    blocks = await fetch_commit_blocks(
        tx, identity.namespace, target, note_id=note["note_id"], strict=True
    )
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=blocks,
        author=resolve_author(identity, params),
        source=identity.source,
        message=str(params.get("message") or f"Revert to {target[:10]}"),
    )
    updated, commit_id = await commit_note_blocks(tx, req, ctx.clock())
    return dict(note=updated, commit_id=commit_id, reverted_to=target)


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
        raise RpcError(422, "INVALID_ACL", "Invalid scope_kind or permission")
    scope_val = str(params.get("scope_value", "")).strip()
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


async def link_entities(ctx, tx, identity, params: dict) -> dict:
    _ = ctx
    src = (
        require_text(params.get("src_kind"), INVALID_LINK, "src_kind"),
        require_text(params.get("src_id"), INVALID_LINK, "src_id"),
    )
    dst = (
        require_text(params.get("dst_kind"), INVALID_LINK, "dst_kind"),
        require_text(params.get("dst_id"), INVALID_LINK, "dst_id"),
    )
    rel = str(params.get("relation", "related")).strip() or "related"
    await insert_entity_link(tx, LinkEdge(identity.namespace, src, dst, rel))
    return dict(
        src_kind=src[0], src_id=src[1], dst_kind=dst[0], dst_id=dst[1],
        relation=rel,
    )


async def list_entity_links(ctx, conn, identity, params: dict) -> dict:
    _ = ctx
    kind = require_text(params.get("kind"), INVALID_LINK, "kind is required")
    eid = require_text(params.get("id"), INVALID_LINK, "id is required")
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT src_kind, src_id, dst_kind, dst_id, relation
            FROM entity_links
            WHERE namespace = %s
              AND ((src_kind = %s AND src_id = %s)
                OR (dst_kind = %s AND dst_id = %s))
            ORDER BY created_at DESC
            """,
            (identity.namespace, kind, eid, kind, eid),
        )
        rows = await cur.fetchall()
    return dict(links=[dict(row) for row in rows])


COMMENT_CTX_KEYS = (
    "comment_id",
    "note_id",
    "block_id",
    "author",
    "body",
    "mentions",
)


async def _fetch_open_context_comments(conn, identity) -> list[dict]:
    rules = await load_agent_acl_rules(conn, identity)
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT c.comment_id, c.note_id, c.block_id, c.author,
                   c.body, c.mentions, n.slug, n.collection, n.tags
            FROM note_comments c
            JOIN notes n
              ON n.namespace = c.namespace AND n.note_id = c.note_id
            WHERE c.namespace = %s AND c.status = 'open'
              AND n.deleted_at IS NULL
            ORDER BY c.created_at DESC LIMIT 40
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
    record = await get_note(
        ctx, conn, identity, dict(ref=today_iso, view="outline")
    )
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
        target = str(create_spec.get("target", "doc"))
        spec = dict(create_spec)
        spec.setdefault("author", agent_id)
        if target in ("today", "record"):
            spec["ref"] = "today"
            created = await append_note(ctx, tx, identity, spec)
        else:
            spec.setdefault("title", f"{agent_id} Delivery Report")
            created = await create_note(ctx, tx, identity, spec)
        note_id = created["note"]["note_id"]
    if isinstance(note_id, str) and note_id.strip():
        clean_id = note_id.strip()
        existing = await fetch_note_by_ref(
            tx,
            namespace=identity.namespace,
            ref=clean_id,
            today=ctx.clock().date(),
        )
        if existing is None:
            raise RpcError(404, "NOTE_NOT_FOUND", f"Note not found: {clean_id}")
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
    return None
