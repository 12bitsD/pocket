from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import parse_limit
from .notes_diff import diff_blocks
from .notes_links_svc import (
    attach_delivery_note,
    delete_note_acl,
    get_today_context,
    link_entities,
    list_entity_links,
    list_note_acl,
    set_note_acl,
    unlink_entities,
)
from .notes_read_svc import resolve_author, resolve_note_or_fail
from .notes_store import (
    CommitRequest,
    check_note_acl,
    commit_note_blocks,
    enforce_write_policy,
    fetch_commit_blocks,
    lock_note_for_update,
)
from .validators import require_text

__all__ = [
    "attach_delivery_note",
    "delete_note_acl",
    "diff_note_commits",
    "get_today_context",
    "link_entities",
    "list_entity_links",
    "list_note_acl",
    "list_note_history",
    "revert_note",
    "set_note_acl",
    "unlink_entities",
]

INVALID_REF = "INVALID_REF"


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
    if target == note["head_commit_id"]:
        raise RpcError(422, "ALREADY_AT_COMMIT", "Already at target commit")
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
        base_commit_id=params.get("base_commit_id"),
    )
    updated, commit_id = await commit_note_blocks(tx, req, ctx.clock())
    return dict(note=updated, commit_id=commit_id, reverted_to=target)
