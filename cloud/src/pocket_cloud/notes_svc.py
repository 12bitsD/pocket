from uuid import uuid4

from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row

from .errors import RpcError
from .notes_auth import require_owner_auth
from .notes_blocks import NOTE_KINDS, WRITE_POLICIES, normalize_blocks
from .notes_diff import apply_patch_ops
from .notes_read_svc import (
    INVALID_REF,
    NOTE_NOT_FOUND,
    LinkEdge,
    build_incoming_blocks,
    insert_entity_link,
    parse_slug,
    parse_tags,
    resolve_author,
    resolve_note_or_fail,
)
from .notes_store import (
    CommitRequest,
    check_note_acl,
    commit_note_blocks,
    enforce_write_policy,
    ensure_daily_record,
    fetch_commit_blocks,
    fetch_note_by_ref,
    lock_note_for_update,
    parse_semantic_date,
    serialize_note_row,
)
from .notes_views import extract_search_text
from .sync_log import log_delete, log_upsert
from .validators import parse_iso_date, require_text


def _clean_opt(params: dict, *, key: str, fallback: str) -> str:
    if key not in params or params[key] is None:
        return fallback
    return str(params[key]).strip()


async def _create_record_note(
    tx, identity, params: dict, *, anchor, now
) -> dict:
    note = await ensure_daily_record(tx, identity.namespace, anchor, now)
    await check_note_acl(tx, identity, note, "append")
    incoming = build_incoming_blocks(params)
    if not incoming:
        return dict(note=note, commit_id=note["head_commit_id"])
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )
    enforce_write_policy(identity, note, params)
    existing = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=normalize_blocks(existing + incoming),
        author=resolve_author(identity, params),
        source=identity.source,
        message=str(params.get("message") or "Update daily record"),
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    return dict(note=updated, commit_id=commit_id)


async def _create_doc_note(
    tx, identity, params: dict, *, anchor, now
) -> dict:
    title = require_text(params.get("title"), "INVALID_TITLE", "title required")
    note_id = f"doc_{uuid4().hex[:10]}"
    policy = str(params.get("write_policy", "direct"))
    try:
        await tx.execute(
            """
            INSERT INTO notes (
                namespace, note_id, kind, slug, title, anchor_date,
                collection, tags, summary, write_policy, pinned,
                created_at, updated_at
            ) VALUES (%s, %s, 'doc', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                identity.namespace,
                note_id,
                parse_slug(params.get("slug")),
                title,
                anchor,
                _clean_opt(params, key="collection", fallback=""),
                parse_tags(params.get("tags")),
                _clean_opt(params, key="summary", fallback=""),
                policy,
                bool(params.get("pinned", False)),
                now,
                now,
            ),
        )
    except UniqueViolation as exc:
        raise RpcError(409, "SLUG_CONFLICT", "Slug already in use") from exc
    note = await fetch_note_by_ref(
        tx, namespace=identity.namespace, ref=note_id, today=now.date()
    )
    await check_note_acl(tx, identity, note, "write")
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=build_incoming_blocks(params),
        author=resolve_author(identity, params),
        source=identity.source,
        message=str(params.get("message", "Create document")),
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    if params.get("link_event_id"):
        edge = LinkEdge(
            namespace=identity.namespace,
            src=("note", note_id),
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
    note = await fetch_note_by_ref(
        tx, namespace=identity.namespace, ref=ref, today=today
    )
    if note is not None:
        return note
    sem_date = parse_semantic_date(ref, today)
    if sem_date is None:
        raise RpcError(404, NOTE_NOT_FOUND, f"Note not found: {ref}")
    return await ensure_daily_record(tx, identity.namespace, sem_date, now)


async def append_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    now = ctx.clock()
    note = await _resolve_append_target(tx, identity, ref, now)
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )
    await check_note_acl(tx, identity, note, "append")
    enforce_write_policy(identity, note, params)
    incoming = build_incoming_blocks(params)
    if not incoming:
        raise RpcError(422, "EMPTY_APPEND", "No content or blocks to append")
    existing = await fetch_commit_blocks(
        tx, identity.namespace, note["head_commit_id"], note_id=note["note_id"]
    )
    new_blocks = (
        apply_patch_ops(
            existing,
            [dict(op="append", section=params["section"], blocks=incoming)],
        )
        if params.get("section")
        else normalize_blocks(existing + incoming)
    )
    req = CommitRequest(
        namespace=identity.namespace,
        note=note,
        blocks=new_blocks,
        author=resolve_author(identity, params),
        source=identity.source,
        message=str(params.get("message") or "Append content"),
        base_commit_id=params.get("base_commit_id"),
        allow_rebase=True,
    )
    updated, commit_id = await commit_note_blocks(tx, req, now)
    return dict(
        note=updated,
        commit_id=commit_id,
        appended_ids=[blk["id"] for blk in incoming],
    )


async def patch_note(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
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
        namespace=identity.namespace,
        note=note,
        blocks=new_blocks,
        author=resolve_author(identity, params),
        source=identity.source,
        message=str(params.get("message") or "Patch document"),
        base_commit_id=params.get("base_commit_id"),
        milestone_tag=params.get("milestone_tag"),
    )
    updated, commit_id = await commit_note_blocks(tx, req, ctx.clock())
    return dict(note=updated, commit_id=commit_id)


def _build_meta_fields(note: dict, params: dict) -> dict:
    policy = str(params.get("write_policy", note["write_policy"]))
    if policy not in WRITE_POLICIES:
        raise RpcError(422, "INVALID_POLICY", "Invalid write_policy")
    return dict(
        title=_clean_opt(params, key="title", fallback=note["title"]),
        collection=_clean_opt(
            params, key="collection", fallback=note["collection"]
        ),
        summary=_clean_opt(params, key="summary", fallback=note["summary"]),
        write_policy=policy,
        tags=parse_tags(params["tags"]) if "tags" in params else note["tags"],
        slug=parse_slug(params["slug"]) if "slug" in params else note["slug"],
        pinned=bool(params.get("pinned", note["pinned"])),
    )


async def update_note_meta(ctx, tx, identity, params: dict) -> dict:
    ref = require_text(params.get("ref"), INVALID_REF, "ref is required")
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    note = await lock_note_for_update(
        tx, namespace=identity.namespace, note_id=note["note_id"]
    )
    await check_note_acl(tx, identity, note, "write")
    if "write_policy" in params:
        require_owner_auth(identity, params)
    else:
        enforce_write_policy(identity, note, params)
    fields = _build_meta_fields(note, params)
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
                    fields["title"],
                    fields["collection"],
                    fields["summary"],
                    fields["write_policy"],
                    fields["tags"],
                    fields["slug"],
                    fields["pinned"],
                    search_text,
                    ctx.clock(),
                    identity.namespace,
                    note["note_id"],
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
    note = await resolve_note_or_fail(ctx, tx, identity, ref)
    await check_note_acl(tx, identity, note, "write")
    enforce_write_policy(identity, note, params)
    now = ctx.clock()
    cursor = await tx.execute(
        """
        UPDATE notes
        SET deleted_at = %s, revision = revision + 1, updated_at = %s
        WHERE namespace = %s AND note_id = %s AND deleted_at IS NULL
        RETURNING revision
        """,
        (now, now, identity.namespace, note["note_id"]),
    )
    row = await cursor.fetchone()
    if row is None:
        raise RpcError(404, NOTE_NOT_FOUND, f"Note not found: {ref}")
    rev = int(row[0])
    await log_delete(
        tx,
        namespace=identity.namespace,
        entity_type="note",
        entity_id=note["note_id"],
        revision=rev,
    )
    return dict(note_id=note["note_id"], deleted=True, revision=rev)
