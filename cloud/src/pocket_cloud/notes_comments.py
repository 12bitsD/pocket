import base64
from hashlib import sha256
from pathlib import Path
import re
from uuid import uuid4

from psycopg.rows import dict_row

from .errors import RpcError
from .notes_diff import resolve_comment_anchor
from .notes_proposals import create_proposal, merge_proposal
from .notes_store import (
    check_note_acl,
    fetch_commit_blocks,
    fetch_note_by_ref,
)
from .notes_read_svc import resolve_author
from .validators import require_text

MENTION_RE = re.compile(r"(?<!\w)(@[a-z0-9][a-z0-9_-]{1,30})(?!\w)")
ANCHOR_KINDS = frozenset({"doc", "block", "range"})
ASSET_KINDS = frozenset({"image", "audio", "file"})
MAX_ASSET_BYTES = 10 * 1024 * 1024
INVALID_ASSET = "INVALID_ASSET"
INVALID_COMMENT = "INVALID_COMMENT"


def _serialize_comment(row: dict, blocks: list[dict] | None = None) -> dict:
    item = dict(
        comment_id=row["comment_id"],
        note_id=row["note_id"],
        parent_comment_id=row["parent_comment_id"],
        anchor_kind=row["anchor_kind"],
        block_id=row["block_id"],
        commit_id=row["commit_id"],
        quote_exact=row["quote_exact"],
        quote_prefix=row["quote_prefix"],
        quote_suffix=row["quote_suffix"],
        author=row["author"],
        body=row["body"],
        mentions=list(row["mentions"] or []),
        delivery_id=row["delivery_id"],
        proposal_id=row["proposal_id"],
        status=row["status"],
        created_at=row["created_at"].isoformat(),
        updated_at=row["updated_at"].isoformat(),
    )
    if blocks is not None:
        item["anchor_resolution"] = resolve_comment_anchor(item, blocks)
    return item


async def _load_note(ctx, conn, identity, ref: str) -> dict:
    note = await fetch_note_by_ref(
        conn, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    if note is None:
        raise RpcError(404, "NOTE_NOT_FOUND", f"Note not found: {ref}")
    return note


async def list_comments(ctx, conn, identity, params: dict) -> dict:
    clauses = ["namespace = %s"]
    vals: list = [identity.namespace]
    blocks = None
    if params.get("ref"):
        note = await _load_note(ctx, conn, identity, str(params["ref"]))
        await check_note_acl(conn, identity, note, "read")
        clauses.append("note_id = %s")
        vals.append(note["note_id"])
        blocks = await fetch_commit_blocks(
            conn, identity.namespace, note["head_commit_id"]
        )
    if params.get("status"):
        clauses.append("status = %s")
        vals.append(str(params["status"]))
    if params.get("mention"):
        clauses.append("%s = ANY(mentions)")
        vals.append(str(params["mention"]))
    sql = (
        "SELECT * FROM note_comments WHERE "
        + " AND ".join(clauses)
        + " ORDER BY created_at ASC"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(vals))
        rows = await cur.fetchall()
    return dict(comments=[_serialize_comment(row, blocks) for row in rows])


async def add_comment(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    body = require_text(params.get("body"), "INVALID_BODY", "body is required")
    note = await _load_note(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "read")
    default_anchor = "block" if params.get("block_id") else "doc"
    anchor_kind = str(params.get("anchor_kind", default_anchor))
    if anchor_kind not in ANCHOR_KINDS:
        raise RpcError(
            422, "INVALID_ANCHOR", "anchor_kind must be doc|block|range"
        )
    mentions = sorted(set(MENTION_RE.findall(body)))
    cid = f"cmt_{uuid4().hex[:10]}"
    now = ctx.clock()
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO note_comments (
                namespace, comment_id, note_id, parent_comment_id,
                anchor_kind, block_id, commit_id,
                quote_exact, quote_prefix, quote_suffix,
                author, body, mentions, status, created_at, updated_at
            ) VALUES (
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s, 'open', %s, %s
            ) RETURNING *
            """,
            (
                identity.namespace,
                cid,
                note["note_id"],
                params.get("parent_comment_id"),
                anchor_kind,
                params.get("block_id"),
                note["head_commit_id"],
                str(params.get("quote_exact") or params.get("quote") or ""),
                str(params.get("quote_prefix", "")),
                str(params.get("quote_suffix", "")),
                resolve_author(identity, params),
                body,
                mentions,
                now,
                now,
            ),
        )
        row = await cur.fetchone()
    return dict(comment=_serialize_comment(row))


async def _fetch_parent_comment(
    tx, *, namespace: str, parent_id: str
) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT * FROM note_comments
            WHERE namespace = %s AND comment_id = %s
            """,
            (namespace, parent_id),
        )
        parent = await cur.fetchone()
    if parent is None:
        raise RpcError(404, "COMMENT_NOT_FOUND", f"Comment {parent_id} missing")
    return parent


async def reply_comment(ctx, tx, identity, params: dict) -> dict:
    parent_id = require_text(
        params.get("comment_id"), INVALID_COMMENT, "comment_id required"
    )
    body = require_text(params.get("body"), "INVALID_BODY", "body is required")
    parent = await _fetch_parent_comment(
        tx, namespace=identity.namespace, parent_id=parent_id
    )
    proposal = None
    if params.get("proposal"):
        prop_in = dict(params["proposal"], comment_id=parent_id)
        prop_in.setdefault("ref", parent["note_id"])
        proposal = (await create_proposal(ctx, tx, identity, prop_in))[
            "proposal"
        ]
    cid = f"cmt_{uuid4().hex[:10]}"
    now = ctx.clock()
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO note_comments (
                namespace, comment_id, note_id, parent_comment_id,
                anchor_kind, block_id, commit_id,
                quote_exact, author, body, mentions, proposal_id,
                status, created_at, updated_at
            ) VALUES (
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'open', %s, %s
            ) RETURNING *
            """,
            (
                identity.namespace,
                cid,
                parent["note_id"],
                parent_id,
                parent["anchor_kind"],
                parent["block_id"],
                parent["commit_id"],
                parent["quote_exact"],
                resolve_author(identity, params),
                body,
                sorted(set(MENTION_RE.findall(body))),
                proposal["proposal_id"] if proposal else None,
                now,
                now,
            ),
        )
        row = await cur.fetchone()
    res = dict(comment=_serialize_comment(row))
    if proposal is not None:
        res["proposal"] = proposal
    return res


async def resolve_comment(ctx, tx, identity, params: dict) -> dict:
    cid = require_text(
        params.get("comment_id"), INVALID_COMMENT, "comment_id required"
    )
    status = str(params.get("status", "resolved"))
    if status not in ("open", "resolved"):
        raise RpcError(422, "INVALID_STATUS", "status must be open|resolved")
    merged = None
    if params.get("merge_proposal_id"):
        merged = await merge_proposal(
            ctx, tx, identity, dict(proposal_id=params["merge_proposal_id"])
        )
    now = ctx.clock()
    cursor = await tx.execute(
        """
        UPDATE note_comments
        SET status = %s, updated_at = %s
        WHERE namespace = %s AND (comment_id = %s OR parent_comment_id = %s)
        RETURNING comment_id
        """,
        (status, now, identity.namespace, cid, cid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, "COMMENT_NOT_FOUND", f"Comment {cid} missing")
    res = dict(comment_id=cid, status=status)
    if merged is not None:
        res["merged"] = merged
    return res


def _decode_and_store_asset(
    ctx, *, namespace: str, asset_id: str, raw_b64: str
) -> tuple[str, int, Path]:
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except ValueError as exc:
        raise RpcError(422, "INVALID_BASE64", "Invalid base64 payload") from exc
    if len(raw_bytes) > MAX_ASSET_BYTES:
        raise RpcError(422, "ASSET_TOO_LARGE", "Asset exceeds 10MB limit")
    digest = sha256(raw_bytes).hexdigest()
    base_dir = Path(ctx.settings.assets_dir or "/tmp/pocket-assets")
    target_dir = base_dir / namespace
    target_dir.mkdir(parents=True, exist_ok=True)
    file_path = target_dir / f"{asset_id}_{digest[:8]}"
    file_path.write_bytes(raw_bytes)
    return digest, len(raw_bytes), file_path


async def upload_asset(ctx, tx, identity, params: dict) -> dict:
    kind = str(params.get("kind", "image"))
    if kind not in ASSET_KINDS:
        raise RpcError(422, INVALID_ASSET, "kind must be image|audio|file")
    mime = require_text(params.get("mime_type"), "INVALID_MIME", "mime_type")
    raw_b64 = require_text(
        params.get("data_base64"), INVALID_ASSET, "data_base64 required"
    )
    asset_id = f"ast_{uuid4().hex[:10]}"
    digest, byte_size, file_path = _decode_and_store_asset(
        ctx, namespace=identity.namespace, asset_id=asset_id, raw_b64=raw_b64
    )
    transcript = params.get("transcript")
    t_status = "none"
    if transcript:
        t_status = "done"
    elif kind == "audio":
        t_status = "pending"
    await tx.execute(
        """
        INSERT INTO note_assets (
            namespace, asset_id, kind, mime_type, filename,
            sha256, byte_size, storage_path, transcript, transcript_status
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            identity.namespace,
            asset_id,
            kind,
            mime,
            str(params.get("filename", "")),
            digest,
            byte_size,
            str(file_path),
            transcript,
            t_status,
        ),
    )
    return dict(
        asset_id=asset_id,
        kind=kind,
        mime_type=mime,
        byte_size=byte_size,
        url=f"/v1/assets/{asset_id}",
        transcript=transcript,
        transcript_status=t_status,
    )


async def transcribe_asset(ctx, tx, identity, params: dict) -> dict:
    _ = ctx
    aid = require_text(
        params.get("asset_id"), INVALID_ASSET, "asset_id required"
    )
    text = require_text(
        params.get("transcript"), "INVALID_TRANSCRIPT", "transcript required"
    )
    cursor = await tx.execute(
        """
        UPDATE note_assets
        SET transcript = %s, transcript_status = 'done'
        WHERE namespace = %s AND asset_id = %s
        RETURNING asset_id
        """,
        (text, identity.namespace, aid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(404, "ASSET_NOT_FOUND", f"Asset {aid} not found")
    return dict(asset_id=aid, transcript=text, transcript_status="done")
