from uuid import uuid4

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .errors import RpcError
from .notes_auth import (
    check_note_acl, enforce_write_policy, parse_limit, require_owner_auth,
)
from .notes_blobs import dehydrate_blocks
from .notes_blocks import INVALID_REF, normalize_blocks
from .notes_diff import apply_patch_ops, diff_blocks
from .notes_read_svc import resolve_author, resolve_note_or_fail
from .notes_store import (
    CommitRequest,
    commit_note_blocks,
    fetch_commit_blocks,
    lock_note_for_update,
)
from .sync_log import SyncEntry, append_sync_log
from .validators import require_text

PROPOSAL_NOT_OPEN = "PROPOSAL_NOT_OPEN"


def serialize_proposal(row: dict) -> dict:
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


async def _log_proposal_sync(
    tx, *, namespace: str, proposal_id: str, payload: dict
) -> None:
    await append_sync_log(
        tx,
        SyncEntry(
            entity_type="note_proposal",
            entity_id=proposal_id,
            action="upsert",
            revision=1,
            payload=payload,
            namespace=namespace,
        ),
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


def _attach_open_diffs(rows: list[dict], cur_blocks: list[dict]) -> list[dict]:
    items = []
    for row in rows:
        prop = serialize_proposal(row)
        if prop["status"] == "open":
            prop["diff"] = diff_blocks(cur_blocks, prop["preview_tree"])
        items.append(prop)
    return items


async def list_proposals(ctx, conn, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    note = await resolve_note_or_fail(ctx, conn, identity, ref)
    await check_note_acl(conn, identity, note, "read")
    clauses = ["namespace = %s", "note_id = %s"]
    vals: list = [identity.namespace, note["note_id"]]
    if params.get("status"):
        clauses.append("status = %s")
        vals.append(str(params["status"]))
    vals.append(parse_limit(params.get("limit"), default=50, maximum=200))
    sql = (
        "SELECT * FROM note_proposals WHERE "
        + " AND ".join(clauses)
        + " ORDER BY created_at DESC LIMIT %s"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(vals))
        rows = await cur.fetchall()
    cur_blocks = await fetch_commit_blocks(
        conn, identity.namespace, note["head_commit_id"],
        note_id=note["note_id"],
    )
    return dict(
        note_id=note["note_id"], proposals=_attach_open_diffs(rows, cur_blocks)
    )


def _resolve_proposal_ops(params: dict):
    has_blocks = params.get("blocks") is not None
    has_ops = "ops" in params and params["ops"] is not None
    if has_blocks and not has_ops:
        return [
            dict(op="replace_all", blocks=normalize_blocks(params["blocks"]))
        ]
    return params.get("ops")


async def _insert_proposal_row(tx, row: dict) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO note_proposals (
                namespace, proposal_id, note_id, base_commit_id,
                author, message, ops, preview_tree, status,
                comment_id, created_at
            ) VALUES (
                %(namespace)s, %(proposal_id)s, %(note_id)s, %(base_commit_id)s,
                %(author)s, %(message)s, %(ops)s, %(preview_tree)s, 'open',
                %(comment_id)s, %(created_at)s
            )
            RETURNING *
            """,
            row,
        )
        return await cur.fetchone()


async def create_proposal(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "propose")
    req_base = params.get("base_commit_id")
    if req_base is not None and req_base != note["head_commit_id"]:
        raise RpcError(
            409,
            "COMMIT_CONFLICT",
            f"Base commit {req_base} behind HEAD {note['head_commit_id']}",
        )
    comment_id = params.get("comment_id")
    await _verify_comment_on_note(
        tx, namespace=identity.namespace, note_id=note["note_id"],
        comment_id=str(comment_id) if comment_id else None,
    )
    base_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    ops = _resolve_proposal_ops(params)
    stored = await dehydrate_blocks(
        tx, identity.namespace, apply_patch_ops(base_blocks, ops)
    )
    pid = f"prp_{uuid4().hex[:10]}"
    row = await _insert_proposal_row(
        tx,
        dict(
            namespace=identity.namespace,
            proposal_id=pid,
            note_id=note["note_id"],
            base_commit_id=note["head_commit_id"],
            author=resolve_author(identity, params),
            message=str(params.get("message") or "Proposed edits"),
            ops=Jsonb(ops),
            preview_tree=Jsonb(stored),
            comment_id=comment_id,
            created_at=ctx.clock(),
        ),
    )
    prop = serialize_proposal(row)
    prop["diff"] = diff_blocks(base_blocks, stored)
    await _log_proposal_sync(
        tx, namespace=identity.namespace, proposal_id=pid,
        payload=dict(proposal_id=pid, note_id=note["note_id"], status="open"),
    )
    return dict(proposal=prop)


def _insert_new_picked(
    merged: list[dict],
    preview_tree: list[dict],
    picked: set[str],
    cur_ids: set[str],
) -> list[dict]:
    out = list(merged)
    for idx, blk in enumerate(preview_tree):
        if blk["id"] not in picked or blk["id"] in cur_ids:
            continue
        anchor_id = preview_tree[idx - 1]["id"] if idx > 0 else None
        pos = next(
            (i + 1 for i, b in enumerate(out) if b["id"] == anchor_id),
            len(out),
        )
        out.insert(pos, blk)
    return out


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
    return _insert_new_picked(merged, row["preview_tree"], picked, cur_ids)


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
            422, "PROPOSAL_NOTE_MISMATCH", "Proposal belongs to another note"
        )
    return row


def _check_not_stale_replace_all(row: dict, note: dict, params: dict) -> None:
    has_replace = any(
        isinstance(op, dict) and op.get("op") == "replace_all"
        for op in (row.get("ops") or [])
    )
    if (
        has_replace
        and row.get("base_commit_id") != note["head_commit_id"]
        and not params.get("force")
    ):
        raise RpcError(
            409,
            "PROPOSAL_STALE",
            "Proposal replaces entire document based on an older commit",
        )


async def _mark_proposal_merged(tx, *, namespace: str, pid: str, now) -> None:
    cursor = await tx.execute(
        """
        UPDATE note_proposals SET status = 'merged', resolved_at = %s
        WHERE namespace = %s AND proposal_id = %s AND status = 'open'
        RETURNING proposal_id
        """,
        (now, namespace, pid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, PROPOSAL_NOT_OPEN, f"Open proposal {pid} missing")


async def merge_proposal(ctx, tx, identity, params: dict) -> dict:
    require_owner_auth(identity, params)
    pid = require_text(
        params.get("proposal_id"), "INVALID_PROPOSAL", "proposal_id required"
    )
    row = await _fetch_open_proposal(
        tx, namespace=identity.namespace, pid=pid,
        expected_note=params.get("expected_note_id"),
    )
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=row["note_id"]
    )
    enforce_write_policy(identity, note, params)
    _check_not_stale_replace_all(row, note, params)
    cur_blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    base_blocks = await fetch_commit_blocks(
        tx, identity.namespace, row["base_commit_id"], note_id=note["note_id"]
    )
    now = ctx.clock()
    picked = params.get("selected_block_ids") or params.get("block_ids")
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=_select_merged_blocks(cur_blocks, row, picked, base_blocks),
        author=row["author"],
        source=identity.source,
        message=row["message"] or f"Merge {pid}",
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    await _mark_proposal_merged(
        tx, namespace=identity.namespace, pid=pid, now=now
    )
    await _log_proposal_sync(
        tx, namespace=identity.namespace, proposal_id=pid,
        payload=dict(proposal_id=pid, note_id=note["note_id"], status="merged"),
    )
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
        RETURNING proposal_id, note_id
        """,
        (now, identity.namespace, pid),
    )
    row = await cursor.fetchone()
    if row is None:
        raise RpcError(404, PROPOSAL_NOT_OPEN, f"Open proposal {pid} missing")
    await _log_proposal_sync(
        tx, namespace=identity.namespace, proposal_id=pid,
        payload=dict(proposal_id=pid, note_id=row[1], status="discarded"),
    )
    return dict(proposal_id=pid, note_id=row[1], status="discarded")
