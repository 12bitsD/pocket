import re
from uuid import uuid4

from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import (
    load_agent_acl_rules,
    note_allowed_by_rules,
    require_owner_auth,
)
from .notes_diff import resolve_comment_anchor
from .notes_proposals import create_proposal, merge_proposal
from .notes_read_svc import resolve_author, resolve_note_or_fail
from .notes_store import check_note_acl, fetch_commit_blocks
from .validators import require_text

MENTION_RE = re.compile(r"(?<!\w)(@[a-z0-9][a-z0-9_-]{1,30})(?!\w)")
ANCHOR_KINDS = frozenset({"doc", "block", "range"})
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


async def _fetch_comment(tx, *, namespace: str, comment_id: str) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT * FROM note_comments
            WHERE namespace = %s AND comment_id = %s
            """,
            (namespace, comment_id),
        )
        row = await cur.fetchone()
    if row is None:
        raise RpcError(
            404, "COMMENT_NOT_FOUND", f"Comment {comment_id} missing"
        )
    return row


async def list_comments(ctx, conn, identity, params: dict) -> dict:
    clauses = ["c.namespace = %s", "n.deleted_at IS NULL"]
    vals: list = [identity.namespace]
    blocks = None
    rules = None
    if params.get("ref"):
        note = await resolve_note_or_fail(
            ctx, conn, identity, str(params["ref"])
        )
        await check_note_acl(conn, identity, note, "read")
        clauses.append("c.note_id = %s")
        vals.append(note["note_id"])
        blocks = await fetch_commit_blocks(
            conn,
            identity.namespace,
            note["head_commit_id"],
            note_id=note["note_id"],
        )
    else:
        rules = await load_agent_acl_rules(conn, identity)
    if params.get("status"):
        clauses.append("c.status = %s")
        vals.append(str(params["status"]))
    if params.get("mention"):
        clauses.append("%s = ANY(c.mentions)")
        vals.append(str(params["mention"]))
    sql = (
        "SELECT c.*, n.slug AS _slug, n.collection AS _col, n.tags AS _tags "
        "FROM note_comments c JOIN notes n "
        "ON n.namespace = c.namespace AND n.note_id = c.note_id "
        "WHERE " + " AND ".join(clauses) + " ORDER BY c.created_at ASC"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(vals))
        rows = await cur.fetchall()
    out = []
    for row in rows:
        if rules:
            meta = dict(
                note_id=row["note_id"],
                slug=row["_slug"],
                collection=row["_col"],
                tags=list(row["_tags"] or []),
            )
            if not note_allowed_by_rules(rules, meta, "read"):
                continue
        out.append(_serialize_comment(row, blocks))
    return dict(comments=out)


def _resolve_anchor_kind(params: dict, quote: str) -> str:
    if quote:
        default_anchor = "range"
    elif params.get("block_id"):
        default_anchor = "block"
    else:
        default_anchor = "doc"
    anchor_kind = str(params.get("anchor_kind") or default_anchor)
    if anchor_kind not in ANCHOR_KINDS:
        raise RpcError(
            422, "INVALID_ANCHOR", "anchor_kind must be doc|block|range"
        )
    return anchor_kind


async def _verify_parent_same_note(
    tx, *, namespace: str, note_id: str, parent_id
) -> None:
    if not parent_id:
        return
    parent = await _fetch_comment(
        tx, namespace=namespace, comment_id=str(parent_id)
    )
    if parent["note_id"] != note_id:
        raise RpcError(
            422, "INVALID_PARENT", "Parent comment belongs to another note"
        )


async def add_comment(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), "INVALID_REF", "ref is required")
    body = require_text(params.get("body"), "INVALID_BODY", "body is required")
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "read")
    parent_id = params.get("parent_comment_id")
    await _verify_parent_same_note(
        tx,
        namespace=identity.namespace,
        note_id=note["note_id"],
        parent_id=parent_id,
    )
    quote = str(params.get("quote_exact") or params.get("quote") or "")
    anchor_kind = _resolve_anchor_kind(params, quote)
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
                f"cmt_{uuid4().hex[:10]}",
                note["note_id"],
                parent_id,
                anchor_kind,
                params.get("block_id"),
                note["head_commit_id"],
                quote,
                str(params.get("quote_prefix") or ""),
                str(params.get("quote_suffix") or ""),
                resolve_author(identity, params),
                body,
                sorted(set(MENTION_RE.findall(body))),
                now,
                now,
            ),
        )
        row = await cur.fetchone()
    return dict(comment=_serialize_comment(row))


async def _maybe_create_reply_proposal(
    ctx, tx, identity, *, parent: dict, raw_prop, author: str
) -> dict | None:
    if raw_prop is None:
        return None
    if not isinstance(raw_prop, dict):
        raise RpcError(
            422, "INVALID_PROPOSAL", "proposal must be a JSON object"
        )
    if "*" not in identity.scopes and "note.propose" not in identity.scopes:
        raise RpcError(403, "FORBIDDEN", "Missing required scope: note.propose")
    prop_in = dict(
        raw_prop, comment_id=parent["comment_id"], ref=parent["note_id"]
    )
    if not str(prop_in.get("author") or "").strip():
        prop_in["author"] = author
    return (await create_proposal(ctx, tx, identity, prop_in))["proposal"]


async def reply_comment(ctx, tx, identity, params: dict) -> dict:
    parent_id = require_text(
        params.get("comment_id"), INVALID_COMMENT, "comment_id required"
    )
    body = require_text(params.get("body"), "INVALID_BODY", "body is required")
    parent = await _fetch_comment(
        tx, namespace=identity.namespace, comment_id=parent_id
    )
    note = await resolve_note_or_fail(ctx, tx, identity, parent["note_id"])
    await check_note_acl(tx, identity, note, "read")
    author = resolve_author(identity, params)
    proposal = await _maybe_create_reply_proposal(
        ctx,
        tx,
        identity,
        parent=parent,
        raw_prop=params.get("proposal"),
        author=author,
    )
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
                f"cmt_{uuid4().hex[:10]}",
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
    comment = await _fetch_comment(
        tx, namespace=identity.namespace, comment_id=cid
    )
    note = await resolve_note_or_fail(ctx, tx, identity, comment["note_id"])
    await check_note_acl(tx, identity, note, "read")
    merged = None
    if params.get("merge_proposal_id"):
        if status != "resolved":
            raise RpcError(
                422,
                "INVALID_STATUS",
                "merge_proposal_id requires status='resolved'",
            )
        require_owner_auth(identity, params)
        merged = await merge_proposal(
            ctx,
            tx,
            identity,
            dict(
                proposal_id=params["merge_proposal_id"],
                expected_note_id=comment["note_id"],
                author=params.get("author"),
            ),
        )
    now = ctx.clock()
    await tx.execute(
        """
        UPDATE note_comments
        SET status = %s, updated_at = %s
        WHERE namespace = %s AND (comment_id = %s OR parent_comment_id = %s)
        """,
        (status, now, identity.namespace, cid, cid),
    )
    res = dict(comment_id=cid, status=status)
    if merged is not None:
        res["merged"] = merged
    return res
