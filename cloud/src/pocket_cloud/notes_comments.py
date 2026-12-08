import re
from uuid import uuid4

from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import (
    check_note_acl, is_agent_caller, load_agent_acl_rules, normalize_agent_id,
    note_allowed_by_rules, parse_limit, require_owner_auth,
)
from .notes_blocks import INVALID_REF
from .notes_diff import resolve_comment_anchor
from .notes_proposals import create_proposal, merge_proposal
from .notes_read_svc import resolve_author, resolve_note_or_fail
from .notes_store import fetch_commit_blocks
from .sync_log import SyncEntry, append_sync_log
from .validators import require_text

MENTION_RE = re.compile(
    r"(?<![A-Za-z0-9_])(@[a-z0-9][a-z0-9_-]{1,30})(?![A-Za-z0-9_-])",
    re.IGNORECASE,
)
ANCHOR_KINDS = frozenset({"doc", "block", "range"})
INVALID_COMMENT = "INVALID_COMMENT"
INVALID_BODY = "INVALID_BODY"
MAX_COMMENT_BODY = 16000
MAX_QUOTE_LEN = 2000


def _extract_mentions(body: str) -> list[str]:
    return sorted({m.lower() for m in MENTION_RE.findall(body)})


def _require_body(params: dict) -> str:
    body = require_text(params.get("body"), INVALID_BODY, "body is required")
    if len(body) > MAX_COMMENT_BODY:
        raise RpcError(422, INVALID_BODY, "Comment body too long")
    return body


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


async def _log_comment_sync(
    tx, *, namespace: str, comment_id: str, payload: dict
) -> None:
    await append_sync_log(
        tx,
        SyncEntry(
            entity_type="note_comment",
            entity_id=comment_id,
            action="upsert",
            revision=1,
            payload=payload,
            namespace=namespace,
        ),
    )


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


async def _insert_comment_row(tx, row: dict) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO note_comments (
                namespace, comment_id, note_id, parent_comment_id, anchor_kind,
                block_id, commit_id, quote_exact, quote_prefix, quote_suffix,
                author, body, mentions, proposal_id, status,
                created_at, updated_at
            ) VALUES (
                %(namespace)s, %(comment_id)s, %(note_id)s,
                %(parent_comment_id)s, %(anchor_kind)s, %(block_id)s,
                %(commit_id)s, %(quote_exact)s, %(quote_prefix)s,
                %(quote_suffix)s, %(author)s, %(body)s, %(mentions)s,
                %(proposal_id)s, 'open', %(now)s, %(now)s
            ) RETURNING *
            """,
            row,
        )
        return await cur.fetchone()


def _filter_visible_comments(rows: list[dict], rules, blocks) -> list[dict]:
    out: list[dict] = []
    for row in rows:
        if rules:
            meta = dict(
                note_id=row["note_id"], slug=row["_slug"],
                collection=row["_col"], tags=list(row["_tags"] or []),
            )
            if not note_allowed_by_rules(rules, meta, "read"):
                continue
        out.append(_serialize_comment(row, blocks))
    return out


async def list_comments(ctx, conn, identity, params: dict) -> dict:
    clauses = ["c.namespace = %s", "n.deleted_at IS NULL"]
    vals: list = [identity.namespace]
    blocks, rules = None, None
    if params.get("ref"):
        note = await resolve_note_or_fail(
            ctx, conn, identity, str(params["ref"])
        )
        await check_note_acl(conn, identity, note, "read")
        clauses.append("c.note_id = %s")
        vals.append(note["note_id"])
        blocks = await fetch_commit_blocks(
            conn, identity.namespace, note["head_commit_id"],
            note_id=note["note_id"],
        )
    else:
        rules = await load_agent_acl_rules(conn, identity)
    if params.get("status"):
        clauses.append("c.status = %s")
        vals.append(str(params["status"]))
    if params.get("mention"):
        clauses.append("%s = ANY(c.mentions)")
        vals.append(normalize_agent_id(str(params["mention"])))
    vals.append(parse_limit(params.get("limit"), default=200, maximum=500))
    sql = (
        "SELECT c.*, n.slug AS _slug, n.collection AS _col, n.tags AS _tags "
        "FROM note_comments c JOIN notes n "
        "ON n.namespace = c.namespace AND n.note_id = c.note_id "
        "WHERE " + " AND ".join(clauses) + " ORDER BY c.created_at ASC LIMIT %s"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, tuple(vals))
        rows = await cur.fetchall()
    return dict(comments=_filter_visible_comments(rows, rules, blocks))


def _resolve_anchor_kind(params: dict, quote: str) -> str:
    if quote:
        default = "range"
    elif params.get("block_id"):
        default = "block"
    else:
        default = "doc"
    anchor_kind = str(params.get("anchor_kind") or default)
    if anchor_kind not in ANCHOR_KINDS:
        raise RpcError(
            422, "INVALID_ANCHOR", "anchor_kind must be doc|block|range"
        )
    return anchor_kind


async def _verify_parent_same_note(
    tx, *, namespace: str, note_id: str, parent_id
) -> str | None:
    if not parent_id:
        return None
    parent = await _fetch_comment(
        tx, namespace=namespace, comment_id=str(parent_id)
    )
    if parent["note_id"] != note_id:
        raise RpcError(
            422, "INVALID_PARENT", "Parent comment belongs to another note"
        )
    return parent["parent_comment_id"] or parent["comment_id"]


async def add_comment(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    body = _require_body(params)
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "read")
    root_parent = await _verify_parent_same_note(
        tx, namespace=identity.namespace, note_id=note["note_id"],
        parent_id=params.get("parent_comment_id"),
    )
    quote = str(params.get("quote_exact") or params.get("quote") or "")
    quote = quote[:MAX_QUOTE_LEN]
    cid = f"cmt_{uuid4().hex[:10]}"
    row = await _insert_comment_row(
        tx,
        dict(
            namespace=identity.namespace, comment_id=cid,
            note_id=note["note_id"], parent_comment_id=root_parent,
            anchor_kind=_resolve_anchor_kind(params, quote),
            block_id=params.get("block_id"), commit_id=note["head_commit_id"],
            quote_exact=quote,
            quote_prefix=str(params.get("quote_prefix") or "")[:200],
            quote_suffix=str(params.get("quote_suffix") or "")[:200],
            author=resolve_author(identity, params), body=body,
            mentions=_extract_mentions(body), proposal_id=None, now=ctx.clock(),
        ),
    )
    await _log_comment_sync(
        tx, namespace=identity.namespace, comment_id=cid,
        payload=dict(comment_id=cid, note_id=note["note_id"], status="open"),
    )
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
    body = _require_body(params)
    parent = await _fetch_comment(
        tx, namespace=identity.namespace, comment_id=parent_id
    )
    note = await resolve_note_or_fail(ctx, tx, identity, parent["note_id"])
    await check_note_acl(tx, identity, note, "read")
    root_id = parent["parent_comment_id"] or parent["comment_id"]
    author = resolve_author(identity, params)
    proposal = await _maybe_create_reply_proposal(
        ctx, tx, identity, parent=parent,
        raw_prop=params.get("proposal"), author=author,
    )
    now = ctx.clock()
    cid = f"cmt_{uuid4().hex[:10]}"
    row = await _insert_comment_row(
        tx,
        dict(
            namespace=identity.namespace, comment_id=cid,
            note_id=parent["note_id"], parent_comment_id=root_id,
            anchor_kind=parent["anchor_kind"], block_id=parent["block_id"],
            commit_id=parent["commit_id"], quote_exact=parent["quote_exact"],
            quote_prefix=parent["quote_prefix"],
            quote_suffix=parent["quote_suffix"], author=author, body=body,
            mentions=_extract_mentions(body),
            proposal_id=proposal["proposal_id"] if proposal else None, now=now,
        ),
    )
    if parent["status"] == "resolved":
        await tx.execute(
            "UPDATE note_comments SET status = 'open', updated_at = %s "
            "WHERE namespace = %s AND comment_id = %s",
            (now, identity.namespace, root_id),
        )
    await _log_comment_sync(
        tx, namespace=identity.namespace, comment_id=cid,
        payload=dict(comment_id=cid, note_id=parent["note_id"], status="open"),
    )
    if proposal is not None:
        return dict(comment=_serialize_comment(row), proposal=proposal)
    return dict(comment=_serialize_comment(row))


async def _maybe_merge_on_resolve(
    ctx, tx, identity, params: dict, *, comment: dict, status: str
):
    if not params.get("merge_proposal_id"):
        return None
    if status != "resolved":
        raise RpcError(
            422,
            "INVALID_STATUS",
            "merge_proposal_id requires status='resolved'",
        )
    require_owner_auth(identity, params)
    return await merge_proposal(
        ctx,
        tx,
        identity,
        dict(
            proposal_id=params["merge_proposal_id"],
            expected_note_id=comment["note_id"],
            author=params.get("author"),
        ),
    )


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
    caller = resolve_author(identity, params)
    if is_agent_caller(identity, params) and caller != comment["author"]:
        require_owner_auth(identity, params)
    merged = await _maybe_merge_on_resolve(
        ctx, tx, identity, params, comment=comment, status=status
    )
    now = ctx.clock()
    root_id = comment["parent_comment_id"] or cid
    await tx.execute(
        """
        UPDATE note_comments SET status = %s, updated_at = %s
        WHERE namespace = %s AND (comment_id = %s OR parent_comment_id = %s)
        """,
        (status, now, identity.namespace, root_id, root_id),
    )
    await _log_comment_sync(
        tx, namespace=identity.namespace, comment_id=root_id,
        payload=dict(
            comment_id=root_id, note_id=comment["note_id"], status=status
        ),
    )
    res = dict(comment_id=root_id, status=status)
    if merged is not None:
        res["merged"] = merged
    return res
