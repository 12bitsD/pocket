from uuid import uuid4

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .errors import RpcError
from .notes_diff import apply_patch_ops, diff_blocks
from .notes_store import (
    CommitRequest,
    check_note_acl,
    commit_note_blocks,
    fetch_commit_blocks,
    fetch_note_by_ref,
)
from .notes_read_svc import resolve_author
from .validators import require_text


def _serialize_proposal(row: dict) -> dict:
    resolved = row.get("resolved_at")
    return dict(
        proposal_id=row["proposal_id"],
        note_id=row["note_id"],
        base_commit_id=row["base_commit_id"],
        author=row["author"],
        message=row["message"],
        ops=list(row["ops"] or []),
        preview_tree=list(row["preview_tree"] or []),
        status=row["status"],
        comment_id=row["comment_id"],
        created_at=row["created_at"].isoformat(),
        resolved_at=resolved.isoformat() if resolved else None,
    )


async def _load_note(ctx, conn, identity, ref: str) -> dict:
    note = await fetch_note_by_ref(
        conn, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    if note is None:
        raise RpcError(404, "NOTE_NOT_FOUND", f"Note not found: {ref}")
    return note


async def list_proposals(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    note = await _load_note(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    clauses = ["namespace = %s", "note_id = %s"]
    vals: list = [identity.namespace, note["note_id"]]
    if params.get("status"):
        clauses.append("status = %s")
        vals.append(str(params["status"]))
    sql = (
        "SELECT * FROM note_proposals WHERE "
        + " AND ".join(clauses)
        + " ORDER BY created_at DESC"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(vals))
        rows = await cur.fetchall()
    cur_blocks = await fetch_commit_blocks(
        conn, identity.namespace, note["head_commit_id"]
    )
    items = []
    for row in rows:
        prop = _serialize_proposal(row)
        prop["diff"] = diff_blocks(cur_blocks, prop["preview_tree"])
        items.append(prop)
    return dict(note_id=note["note_id"], proposals=items)


async def create_proposal(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    note = await _load_note(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "propose")
    base_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"]
    )
    ops = params.get("ops")
    preview = apply_patch_ops(base_blocks, ops)
    pid = f"prp_{uuid4().hex[:10]}"
    now = ctx.clock()
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO note_proposals (
                namespace, proposal_id, note_id, base_commit_id,
                author, message, ops, preview_tree, status,
                comment_id, created_at
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'open', %s, %s)
            RETURNING *
            """,
            (
                identity.namespace,
                pid,
                note["note_id"],
                note["head_commit_id"],
                resolve_author(identity, params),
                str(params.get("message", "Proposed edits")),
                Jsonb(ops),
                Jsonb(preview),
                params.get("comment_id"),
                now,
            ),
        )
        row = await cur.fetchone()
    prop = _serialize_proposal(row)
    prop["diff"] = diff_blocks(base_blocks, preview)
    return dict(proposal=prop)


def _select_merged_blocks(
    cur_blocks: list[dict], row: dict, selected_ids
) -> list[dict]:
    if not isinstance(selected_ids, list) or not selected_ids:
        return apply_patch_ops(cur_blocks, row["ops"])
    picked = {str(x) for x in selected_ids}
    preview_map = {b["id"]: b for b in row["preview_tree"]}
    merged = [preview_map.get(b["id"], b) for b in cur_blocks]
    cur_ids = {b["id"] for b in cur_blocks}
    for blk in row["preview_tree"]:
        if blk["id"] in picked and blk["id"] not in cur_ids:
            merged.append(blk)
    return merged


async def merge_proposal(ctx, tx, identity, params: dict) -> dict:
    pid = require_text(
        params.get("proposal_id"), "INVALID_PROPOSAL", "proposal_id required"
    )
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT * FROM note_proposals
            WHERE namespace = %s AND proposal_id = %s
            """,
            (identity.namespace, pid),
        )
        row = await cur.fetchone()
    if row is None or row["status"] != "open":
        raise RpcError(404, "PROPOSAL_NOT_OPEN", f"Open proposal {pid} missing")
    note = await _load_note(ctx, tx, identity, row["note_id"])
    cur_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"]
    )
    merged = _select_merged_blocks(cur_blocks, row, params.get("block_ids"))
    now = ctx.clock()
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=merged,
        author=row["author"],
        source=identity.source,
        message=row["message"] or f"Merge {pid}",
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    await tx.execute(
        """
        UPDATE note_proposals
        SET status = 'merged', resolved_at = %s
        WHERE namespace = %s AND proposal_id = %s
        """,
        (now, identity.namespace, pid),
    )
    return dict(
        proposal_id=pid, status="merged", note=updated, commit_id=commit_id
    )


async def discard_proposal(ctx, tx, identity, params: dict) -> dict:
    pid = require_text(
        params.get("proposal_id"), "INVALID_PROPOSAL", "proposal_id required"
    )
    now = ctx.clock()
    cursor = await tx.execute(
        """
        UPDATE note_proposals
        SET status = 'discarded', resolved_at = %s
        WHERE namespace = %s AND proposal_id = %s AND status = 'open'
        RETURNING proposal_id
        """,
        (now, identity.namespace, pid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, "PROPOSAL_NOT_OPEN", f"Open proposal {pid} missing")
    return dict(proposal_id=pid, status="discarded")
