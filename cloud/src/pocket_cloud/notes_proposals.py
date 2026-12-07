from uuid import uuid4

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .errors import RpcError
from .notes_auth import require_owner_auth
from .notes_blocks import normalize_blocks
from .notes_diff import apply_patch_ops, diff_blocks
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

PROPOSAL_NOT_OPEN = "PROPOSAL_NOT_OPEN"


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


async def _verify_comment_on_note(
    tx, *, namespace: str, note_id: str, comment_id: str | None
) -> None:
    if not comment_id:
        return
    cursor = await tx.execute(
        """
        SELECT 1 FROM note_comments
        WHERE namespace = %s AND note_id = %s AND comment_id = %s
        """,
        (namespace, note_id, comment_id),
    )
    if await cursor.fetchone() is None:
        raise RpcError(
            404,
            "COMMENT_NOT_FOUND",
            f"Comment {comment_id} not found on this note",
        )


async def list_proposals(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    note = await resolve_note_or_fail(ctx, conn, identity, ref)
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
        conn,
        identity.namespace,
        note["head_commit_id"],
        note_id=note["note_id"],
    )
    items = []
    for row in rows:
        prop = _serialize_proposal(row)
        prop["diff"] = diff_blocks(cur_blocks, prop["preview_tree"])
        items.append(prop)
    return dict(note_id=note["note_id"], proposals=items)


async def create_proposal(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "propose")
    comment_id = params.get("comment_id")
    await _verify_comment_on_note(
        tx,
        namespace=identity.namespace,
        note_id=note["note_id"],
        comment_id=str(comment_id) if comment_id else None,
    )
    base_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    if params.get("blocks") is not None and not params.get("ops"):
        ops = [
            dict(op="replace_all", blocks=normalize_blocks(params["blocks"]))
        ]
    else:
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
                str(params.get("message") or "Proposed edits"),
                Jsonb(ops),
                Jsonb(preview),
                comment_id,
                now,
            ),
        )
        row = await cur.fetchone()
    prop = _serialize_proposal(row)
    prop["diff"] = diff_blocks(base_blocks, preview)
    return dict(proposal=prop)


def _select_merged_blocks(
    cur_blocks: list[dict],
    row: dict,
    selected_ids,
    base_blocks: list[dict],
) -> list[dict]:
    if not isinstance(selected_ids, list) or not selected_ids:
        return apply_patch_ops(cur_blocks, row["ops"])
    picked = {str(x) for x in selected_ids}
    preview_map = {b["id"]: b for b in row["preview_tree"]}
    base_ids = {b["id"] for b in base_blocks}
    merged: list[dict] = []
    for blk in cur_blocks:
        bid = blk["id"]
        if bid not in picked:
            merged.append(blk)
        elif bid in preview_map:
            merged.append(preview_map[bid])
        elif bid not in base_ids:
            merged.append(blk)
    cur_ids = {b["id"] for b in cur_blocks}
    for blk in row["preview_tree"]:
        if blk["id"] in picked and blk["id"] not in cur_ids:
            merged.append(blk)
    return merged


async def _fetch_open_proposal(
    tx, *, namespace: str, pid: str, expected_note: str | None
) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT * FROM note_proposals
            WHERE namespace = %s AND proposal_id = %s
            FOR UPDATE
            """,
            (namespace, pid),
        )
        row = await cur.fetchone()
    if row is None or row["status"] != "open":
        raise RpcError(404, PROPOSAL_NOT_OPEN, f"Open proposal {pid} missing")
    if expected_note and row["note_id"] != expected_note:
        raise RpcError(
            422,
            "PROPOSAL_NOTE_MISMATCH",
            "Proposal belongs to a different note",
        )
    return row


async def merge_proposal(ctx, tx, identity, params: dict) -> dict:
    require_owner_auth(identity, params)
    pid = require_text(
        params.get("proposal_id"), "INVALID_PROPOSAL", "proposal_id required"
    )
    row = await _fetch_open_proposal(
        tx,
        namespace=identity.namespace,
        pid=pid,
        expected_note=params.get("expected_note_id"),
    )
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=row["note_id"]
    )
    enforce_write_policy(identity, note, params)
    cur_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    base_blocks = await fetch_commit_blocks(
        tx, identity.namespace, row["base_commit_id"], note_id=note["note_id"]
    )
    now = ctx.clock()
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=_select_merged_blocks(
            cur_blocks, row, params.get("block_ids"), base_blocks
        ),
        author=row["author"],
        source=identity.source,
        message=row["message"] or f"Merge {pid}",
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    cursor = await tx.execute(
        """
        UPDATE note_proposals
        SET status = 'merged', resolved_at = %s
        WHERE namespace = %s AND proposal_id = %s AND status = 'open'
        RETURNING proposal_id
        """,
        (now, identity.namespace, pid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, PROPOSAL_NOT_OPEN, f"Open proposal {pid} missing")
    return dict(
        proposal_id=pid, status="merged", note=updated, commit_id=commit_id
    )


async def discard_proposal(ctx, tx, identity, params: dict) -> dict:
    require_owner_auth(identity, params)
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
        raise RpcError(404, PROPOSAL_NOT_OPEN, f"Open proposal {pid} missing")
    return dict(proposal_id=pid, status="discarded")
