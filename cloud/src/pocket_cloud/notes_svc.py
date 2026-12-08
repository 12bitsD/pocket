from uuid import uuid4

from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import (
    check_note_acl, enforce_write_policy, is_agent_caller, require_owner_auth,
)
from .notes_blocks import NOTE_KINDS, WRITE_POLICIES, normalize_blocks
from .notes_diff import apply_patch_ops
from .notes_read_svc import (
    INVALID_REF, NOTE_NOT_FOUND, LinkEdge, build_incoming_blocks,
    insert_entity_link, parse_slug, parse_tags, resolve_author,
)
from .notes_store import (
    CommitRequest, commit_note_blocks, ensure_daily_record,
    fetch_commit_blocks, lock_note_by_ref, lock_note_for_update,
    parse_semantic_date, serialize_note_row,
)
from .notes_views import extract_search_text
from .sync_log import log_delete, log_upsert
from .validators import parse_iso_date, require_text


def _clean_opt(params: dict, *, key: str, fallback: str) -> str:
    if key not in params or params[key] is None:
        return fallback
    return str(params[key]).strip()


def _parse_bool(raw, *, fallback: bool) -> bool:
    if raw is None:
        return fallback
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, str):
        low = raw.strip().lower()
        if low in ("true", "1", "yes"):
            return True
        if low in ("false", "0", "no"):
            return False
    raise RpcError(422, "INVALID_PARAMS", "pinned must be a boolean")


async def _create_record_note(
    tx, identity, params: dict, *, anchor, now
) -> dict:
    candidate = dict(
        note_id=f"rec_{anchor.strftime('%Y%m%d')}",
        kind="record", slug=None, collection="", tags=[],
    )
    await check_note_acl(tx, identity, candidate, "append")
    note = await ensure_daily_record(tx, identity.namespace, anchor, now)
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )
    await check_note_acl(tx, identity, note, "append")
    enforce_write_policy(identity, note, params)
    incoming = build_incoming_blocks(params)
    if not incoming:
        return dict(note=note, commit_id=note["head_commit_id"])
    existing = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    req = CommitRequest(
        namespace=identity.namespace, note=note,
        blocks=normalize_blocks(existing + incoming),
        author=resolve_author(identity, params), source=identity.source,
        message=str(params.get("message") or "Update daily record"),
        locked=note,
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    return dict(note=updated, commit_id=commit_id)


async def _insert_doc_row(
    tx, identity, params: dict, *, note_id: str, anchor, now
) -> dict:
    title = require_text(params.get("title"), "INVALID_TITLE", "title required")
    policy = str(params.get("write_policy", "direct"))
    if policy == "locked" and is_agent_caller(identity, params):
        raise RpcError(403, "FORBIDDEN", "Agents cannot create locked docs")
    slug = parse_slug(params.get("slug"))
    collection = _clean_opt(params, key="collection", fallback="")
    tags = parse_tags(params.get("tags"))
    candidate = dict(
        note_id=note_id, kind="doc", slug=slug,
        collection=collection, tags=tags,
    )
    await check_note_acl(tx, identity, candidate, "write")
    try:
        async with tx.cursor(row_factory=dict_row) as cur:
            await cur.execute(
                """
                INSERT INTO notes (
                    namespace, note_id, kind, slug, title, anchor_date,
                    collection, tags, summary, write_policy, pinned,
                    created_at, updated_at
                ) VALUES (
                    %s, %s, 'doc', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
                )
                RETURNING *
                """,
                (
                    identity.namespace, note_id, slug, title[:240], anchor,
                    collection[:120], tags,
                    _clean_opt(params, key="summary", fallback="")[:1000],
                    policy, _parse_bool(params.get("pinned"), fallback=False),
                    now, now,
                ),
            )
            return serialize_note_row(await cur.fetchone())
    except UniqueViolation as exc:
        raise RpcError(409, "SLUG_CONFLICT", "Slug already in use") from exc


async def _create_doc_note(
    tx, identity, params: dict, *, anchor, now
) -> dict:
    note_id = f"doc_{uuid4().hex[:10]}"
    note = await _insert_doc_row(
        tx, identity, params, note_id=note_id, anchor=anchor, now=now
    )
    req = CommitRequest(
        namespace=identity.namespace, note=note,
        blocks=build_incoming_blocks(params),
        author=resolve_author(identity, params), source=identity.source,
        message=str(params.get("message", "Create document")),
        locked=note,
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    if params.get("link_event_id"):
        edge = LinkEdge(
            namespace=identity.namespace, src=("note", note_id),
            dst=("event", str(params["link_event_id"])),
            relation="meeting_note",
        )
        await insert_entity_link(tx, edge)
    return dict(note=updated, commit_id=commit_id)


async def create_note(ctx, tx, identity, params: dict) -> dict:
    now = ctx.clock()
    kind = str(params.get("kind", "doc"))
    policy = str(params.get("write_policy", "direct"))
    if kind not in NOTE_KINDS or policy not in WRITE_POLICIES:
        raise RpcError(422, "INVALID_PARAMS", "Invalid kind or write_policy")
    anchor = None
    if params.get("anchor_date"):
        anchor = parse_iso_date(params["anchor_date"], "anchor_date")
    elif kind == "record":
        anchor = now.date()
    if kind == "record":
        return await _create_record_note(
            tx, identity, params, anchor=anchor, now=now
        )
    return await _create_doc_note(tx, identity, params, anchor=anchor, now=now)


async def _resolve_append_target(tx, identity, ref: str, now) -> dict:
    today = now.date()
    try:
        return await lock_note_by_ref(
            tx, namespace=identity.namespace, ref=ref, today=today
        )
    except RpcError as exc:
        if exc.code != NOTE_NOT_FOUND:
            raise
    sem_date = parse_semantic_date(ref, today)
    if sem_date is None:
        raise RpcError(404, NOTE_NOT_FOUND, f"Note not found: {ref}")
    candidate = dict(
        note_id=f"rec_{sem_date.strftime('%Y%m%d')}",
        kind="record", slug=None, collection="", tags=[],
    )
    await check_note_acl(tx, identity, candidate, "append")
    note = await ensure_daily_record(tx, identity.namespace, sem_date, now)
    return await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )


def _merge_appended_blocks(
    existing: list[dict], incoming: list[dict], section
) -> list[dict]:
    if section:
        return apply_patch_ops(
            existing, [dict(op="append", section=section, blocks=incoming)]
        )
    return normalize_blocks(existing + incoming)


async def append_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    now = ctx.clock()
    note = await _resolve_append_target(tx, identity, ref, now)
    await check_note_acl(tx, identity, note, "append")
    enforce_write_policy(identity, note, params)
    incoming = build_incoming_blocks(params)
    if not incoming:
        raise RpcError(422, "EMPTY_APPEND", "No content or blocks to append")
    existing = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    new_blocks = _merge_appended_blocks(
        existing, incoming, params.get("section")
    )
    req = CommitRequest(
        namespace=identity.namespace, note=note, blocks=new_blocks,
        author=resolve_author(identity, params), source=identity.source,
        message=str(params.get("message") or "Append content"),
        base_commit_id=params.get("base_commit_id"),
        allow_rebase=params.get("base_commit_id") is None,
        locked=note,
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    old_ids = {blk["id"] for blk in existing}
    return dict(
        note=updated,
        commit_id=commit_id,
        appended_ids=[b["id"] for b in new_blocks if b["id"] not in old_ids],
    )


async def patch_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await lock_note_by_ref(
        tx, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    await check_note_acl(tx, identity, note, "write")
    enforce_write_policy(identity, note, params)
    existing = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    new_blocks = (
        normalize_blocks(params["blocks"])
        if params.get("blocks") is not None
        else apply_patch_ops(existing, params.get("ops"))
    )
    req = CommitRequest(
        namespace=identity.namespace, note=note, blocks=new_blocks,
        author=resolve_author(identity, params), source=identity.source,
        message=str(params.get("message") or "Patch document"),
        base_commit_id=params.get("base_commit_id"),
        milestone_tag=params.get("milestone_tag"),
        locked=note,
    )
    updated, commit_id = await commit_note_blocks(tx, req, ctx.clock())
    return dict(note=updated, commit_id=commit_id)


def _build_meta_fields(note: dict, params: dict) -> dict:
    policy = str(params.get("write_policy", note["write_policy"]))
    if policy not in WRITE_POLICIES:
        raise RpcError(422, "INVALID_POLICY", "Invalid write_policy")
    title = _clean_opt(params, key="title", fallback=note["title"])
    if not title:
        raise RpcError(422, "INVALID_TITLE", "title must not be empty")
    return dict(
        title=title[:240],
        collection=_clean_opt(
            params, key="collection", fallback=note["collection"]
        )[:120],
        summary=_clean_opt(
            params, key="summary", fallback=note["summary"]
        )[:1000],
        write_policy=policy,
        tags=parse_tags(params["tags"]) if "tags" in params else note["tags"],
        slug=parse_slug(params["slug"]) if "slug" in params else note["slug"],
        pinned=_parse_bool(params.get("pinned"), fallback=note["pinned"]),
    )


async def update_note_meta(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await lock_note_by_ref(
        tx, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    await check_note_acl(tx, identity, note, "write")
    fields = _build_meta_fields(note, params)
    policy_changed = (
        "write_policy" in params
        and fields["write_policy"] != note["write_policy"]
    )
    if "write_policy" in params:
        require_owner_auth(identity, params)
    if not policy_changed:
        enforce_write_policy(identity, note, params)
    blocks = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    search_text = extract_search_text({**note, **fields}, blocks)
    try:
        async with tx.cursor(row_factory=dict_row) as cur:
            await cur.execute(
                """
                UPDATE notes
                SET title = %s, collection = %s, summary = %s,
                    write_policy = %s, tags = %s, slug = %s, pinned = %s,
                    search_text = %s, revision = revision + 1, updated_at = %s
                WHERE namespace = %s AND note_id = %s AND deleted_at IS NULL
                RETURNING *
                """,
                (
                    fields["title"], fields["collection"], fields["summary"],
                    fields["write_policy"], fields["tags"], fields["slug"],
                    fields["pinned"], search_text, ctx.clock(),
                    identity.namespace, note["note_id"],
                ),
            )
            updated = serialize_note_row(await cur.fetchone())
    except UniqueViolation as exc:
        raise RpcError(409, "SLUG_CONFLICT", "Slug already in use") from exc
    await log_upsert(
        tx, namespace=identity.namespace, entity_type="note", snapshot=updated
    )
    return dict(note=updated)


async def delete_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await lock_note_by_ref(
        tx, namespace=identity.namespace, ref=ref, today=ctx.clock().date()
    )
    await check_note_acl(tx, identity, note, "write")
    enforce_write_policy(identity, note, params)
    now = ctx.clock()
    cursor = await tx.execute(
        """
        UPDATE notes SET deleted_at = %s, revision = revision + 1,
               updated_at = %s
        WHERE namespace = %s AND note_id = %s AND deleted_at IS NULL
        RETURNING revision
        """,
        (now, now, identity.namespace, note["note_id"]),
    )
    row = await cursor.fetchone()
    if row is None:
        raise RpcError(404, NOTE_NOT_FOUND, f"Note not found: {ref}")
    await tx.execute(
        "UPDATE note_proposals SET status = 'discarded', resolved_at = %s "
        "WHERE namespace = %s AND note_id = %s AND status = 'open'",
        (now, identity.namespace, note["note_id"]),
    )
    await tx.execute(
        "UPDATE note_comments SET status = 'resolved', updated_at = %s "
        "WHERE namespace = %s AND note_id = %s AND status = 'open'",
        (now, identity.namespace, note["note_id"]),
    )
    rev = int(row[0])
    await log_delete(
        tx, namespace=identity.namespace, entity_type="note",
        entity_id=note["note_id"], revision=rev,
    )
    return dict(note_id=note["note_id"], deleted=True, revision=rev)
