from uuid import uuid4

from psycopg.rows import dict_row

from .auth import Identity
from .calendar_svc import list_events
from .errors import RpcError
from .notes_blocks import ACL_PERMS, ACL_SCOPES
from .notes_diff import diff_blocks
from .notes_store import (
    CommitRequest,
    check_note_acl,
    commit_note_blocks,
    fetch_commit_blocks,
    fetch_note_by_ref,
)
from .notes_read_svc import (
    LinkEdge,
    get_note,
    insert_entity_link,
    resolve_author,
)
from .notes_svc import append_note, create_note
from .todo_svc import list_todos
from .validators import require_text

INVALID_REF = "INVALID_REF"
INVALID_LINK = "INVALID_LINK"


async def _load_note(ctx, conn, identity, ref: str) -> dict:
    note = await fetch_note_by_ref(
        conn, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    if note is None:
        raise RpcError(404, "NOTE_NOT_FOUND", f"Note not found: {ref}")
    return note


async def list_note_history(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await _load_note(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    limit = max(1, min(100, int(params.get("limit", 30))))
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
    commits = [
        dict(
            commit_id=row["commit_id"],
            parent_commit_id=row["parent_commit_id"],
            author=row["author"],
            source=row["source"],
            message=row["message"],
            milestone_tag=row["milestone_tag"],
            block_count=int(row["block_count"]),
            created_at=row["created_at"].isoformat(),
        )
        for row in rows
    ]
    return dict(note_id=note["note_id"], commits=commits)


async def diff_note_commits(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await _load_note(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    to_id = params.get("to_commit_id") or note["head_commit_id"]
    from_id = params.get("from_commit_id")
    if not from_id and to_id:
        cursor = await conn.execute(
            """
            SELECT parent_commit_id FROM note_commits
            WHERE namespace = %s AND commit_id = %s
            """,
            (identity.namespace, to_id),
        )
        row = await cursor.fetchone()
        from_id = row[0] if row else None
    old_blocks = await fetch_commit_blocks(conn, identity.namespace, from_id)
    new_blocks = await fetch_commit_blocks(conn, identity.namespace, to_id)
    return dict(
        note_id=note["note_id"],
        from_commit_id=from_id,
        to_commit_id=to_id,
        changes=diff_blocks(old_blocks, new_blocks),
    )


async def revert_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    target = require_text(
        params.get("commit_id"), "INVALID_COMMIT", "commit_id is required"
    )
    note = await _load_note(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "write")
    blocks = await fetch_commit_blocks(tx, identity.namespace, target)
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
    agent_id = require_text(
        params.get("agent_id"), "INVALID_AGENT", "agent_id is required"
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
    _ = ctx, params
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
        src_kind=src[0],
        src_id=src[1],
        dst_kind=dst[0],
        dst_id=dst[1],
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


async def get_today_context(ctx, conn, identity, params: dict) -> dict:
    today_iso = str(params.get("date") or ctx.clock().date().isoformat())
    events = (
        await list_events(
            ctx, conn, identity, dict(start_date=today_iso, end_date=today_iso)
        )
    )["events"]
    todos = (await list_todos(ctx, conn, identity, dict()))["todos"]
    open_todos = [t for t in todos if not t.get("done")]
    record = await get_note(
        ctx, conn, identity, dict(ref=today_iso, view="outline")
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT comment_id, note_id, block_id, author, body, mentions
            FROM note_comments
            WHERE namespace = %s AND status = 'open'
            ORDER BY created_at DESC LIMIT 20
            """,
            (identity.namespace,),
        )
        comments = [dict(row) for row in await cur.fetchall()]
    return dict(
        date=today_iso,
        events=events,
        todos=open_todos,
        record_outline=record,
        open_comments=comments,
    )


async def attach_delivery_note(ctx, tx, row: dict, body: dict) -> str | None:
    note_id = body.get("note_id")
    create_spec = body.get("create_note")
    agent_id = row.get("agent_id", "@agent")
    identity = Identity(
        token_id=f"delivery:{row['todo_id']}",
        kind="agent",
        label=agent_id,
        scopes=["*"],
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
        await insert_entity_link(
            tx,
            LinkEdge(
                identity.namespace,
                ("todo", row["todo_id"]),
                ("note", clean_id),
                "delivery_report",
            ),
        )
        return clean_id
    return None
