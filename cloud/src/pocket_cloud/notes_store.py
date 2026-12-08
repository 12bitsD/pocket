from dataclasses import dataclass
from datetime import date, timedelta
from uuid import uuid4

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .errors import RpcError
from .notes_blocks import (
    BLOB_BLOCK_KINDS,
    BLOB_KIND_MAP,
    content_hash,
)
from .notes_views import extract_search_text
from .sync_log import log_upsert

ISO_DATE_LEN = 10
NOTE_NOT_FOUND = "NOTE_NOT_FOUND"


@dataclass(frozen=True)
class NoteRef:
    namespace: str
    ref: str
    today: date


@dataclass(frozen=True)
class CommitRequest:
    namespace: str
    note: dict
    blocks: list[dict]
    author: str
    source: str
    message: str
    base_commit_id: str | None = None
    milestone_tag: str | None = None
    allow_rebase: bool = False
    locked: dict | None = None


async def store_blob(
    tx, *, namespace: str, kind: str, content: str
) -> str:
    digest = content_hash(content)
    byte_size = len(content.encode("utf-8"))
    await tx.execute(
        """
        INSERT INTO note_blobs (namespace, blob_hash, kind, content, byte_size)
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (namespace, blob_hash) DO NOTHING
        """,
        (namespace, digest, kind, content, byte_size),
    )
    return digest


async def _verify_blob_hashes(
    tx, namespace: str, hashes: set[str]
) -> None:
    if not hashes:
        return
    cursor = await tx.execute(
        """
        SELECT blob_hash FROM note_blobs
        WHERE namespace = %s AND blob_hash = ANY(%s)
        """,
        (namespace, sorted(hashes)),
    )
    found = {row[0] for row in await cursor.fetchall()}
    missing = hashes - found
    if missing:
        bad = sorted(missing)[0]
        raise RpcError(
            422, "INVALID_BLOB_HASH", f"Unknown blob_hash in namespace: {bad}"
        )


async def dehydrate_blocks(
    tx, namespace: str, blocks: list[dict]
) -> list[dict]:
    stored: list[dict] = []
    referenced: set[str] = set()
    for raw in blocks:
        blk = dict(raw)
        props = dict(blk.get("props") or dict())
        raw_content = blk.pop("content", None)
        if blk["kind"] in BLOB_BLOCK_KINDS:
            if raw_content is not None:
                blob_kind = BLOB_KIND_MAP[blk["kind"]]
                props["blob_hash"] = await store_blob(
                    tx, namespace=namespace, kind=blob_kind, content=raw_content
                )
            elif props.get("blob_hash"):
                referenced.add(str(props["blob_hash"]))
        blk["props"] = props
        stored.append(blk)
    await _verify_blob_hashes(tx, namespace, referenced)
    return stored


async def load_blobs_map(
    conn, namespace: str, hashes: list[str]
) -> dict[str, str]:
    unique = sorted({h for h in hashes if h})
    if not unique:
        return dict()
    cursor = await conn.execute(
        """
        SELECT blob_hash, content FROM note_blobs
        WHERE namespace = %s AND blob_hash = ANY(%s)
        """,
        (namespace, unique),
    )
    rows = await cursor.fetchall()
    return {row[0]: row[1] for row in rows}


def _block_blob_hash(blk: dict, block_id: str | None) -> str | None:
    if block_id is not None and blk["id"] != block_id:
        return None
    return (blk.get("props") or dict()).get("blob_hash")


async def hydrate_blocks(
    conn, namespace: str, blocks: list[dict], *, block_id: str | None = None
) -> list[dict]:
    needed = [
        h for blk in blocks if (h := _block_blob_hash(blk, block_id))
    ]
    blobs = await load_blobs_map(conn, namespace, needed)
    out: list[dict] = []
    for blk in blocks:
        copy = dict(blk)
        blob_hash = _block_blob_hash(copy, block_id)
        if blob_hash and blob_hash in blobs:
            copy["content"] = blobs[blob_hash]
        out.append(copy)
    return out


def serialize_note_row(row: dict) -> dict:
    anchor = row.get("anchor_date")
    return dict(
        note_id=row["note_id"],
        kind=row["kind"],
        slug=row["slug"],
        title=row["title"],
        anchor_date=anchor.isoformat() if anchor is not None else None,
        collection=row["collection"],
        tags=list(row["tags"] or []),
        summary=row["summary"],
        head_commit_id=row["head_commit_id"],
        write_policy=row["write_policy"],
        pinned=bool(row["pinned"]),
        revision=int(row["revision"]),
        created_at=row["created_at"].isoformat(),
        updated_at=row["updated_at"].isoformat(),
    )


def parse_semantic_date(ref: str, today: date) -> date | None:
    lower = ref.strip().lower()
    if lower == "today":
        return today
    if lower == "yesterday":
        return today - timedelta(days=1)
    if len(lower) == ISO_DATE_LEN and lower[4] == "-" and lower[7] == "-":
        try:
            return date.fromisoformat(lower)
        except ValueError:
            return None
    return None


def _note_ref_sql(target: NoteRef) -> tuple[str, tuple]:
    sem_date = parse_semantic_date(target.ref, target.today)
    if sem_date is not None:
        return (
            "SELECT * FROM notes WHERE namespace = %s AND kind = 'record' "
            "AND anchor_date = %s AND deleted_at IS NULL",
            (target.namespace, sem_date),
        )
    return (
        "SELECT * FROM notes WHERE namespace = %s AND deleted_at IS NULL "
        "AND (note_id = %s OR slug = %s) "
        "ORDER BY (note_id = %s) DESC LIMIT 1",
        (target.namespace, target.ref, target.ref, target.ref),
    )


async def _select_note_ref(conn, sql: str, args: tuple, suffix: str):
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql + suffix, args)
        return await cur.fetchone()


async def fetch_note_by_ref(
    conn, *, namespace: str, ref: str, today: date
) -> dict | None:
    sql, args = _note_ref_sql(NoteRef(namespace, ref, today))
    row = await _select_note_ref(conn, sql, args, "")
    return serialize_note_row(row) if row is not None else None


async def lock_note_by_ref(
    tx, *, namespace: str, ref: str, today: date
) -> dict:
    sql, args = _note_ref_sql(NoteRef(namespace, ref, today))
    row = await _select_note_ref(tx, sql, args, " FOR UPDATE")
    if row is None:
        raise RpcError(
            404,
            NOTE_NOT_FOUND,
            f"Note not found: {ref}",
            hint="Use note.list or GET /v1/notes to inspect available notes.",
        )
    return serialize_note_row(row)


async def lock_note_for_update(tx, *, namespace: str, note_id: str) -> dict:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT * FROM notes
            WHERE namespace = %s AND note_id = %s AND deleted_at IS NULL
            FOR UPDATE
            """,
            (namespace, note_id),
        )
        row = await cur.fetchone()
    if row is None:
        raise RpcError(404, NOTE_NOT_FOUND, f"Note not found: {note_id}")
    return serialize_note_row(row)


async def ensure_daily_record(
    tx, namespace: str, anchor: date, now
) -> dict:
    existing = await fetch_note_by_ref(
        tx, namespace=namespace, ref=anchor.isoformat(), today=anchor
    )
    if existing is not None:
        return existing
    note_id = f"rec_{anchor.strftime('%Y%m%d')}_{uuid4().hex[:8]}"
    title = f"{anchor.isoformat()} Record"
    commit_id = f"cmt_{uuid4().hex[:12]}"
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            INSERT INTO notes (
                namespace, note_id, kind, title, anchor_date,
                head_commit_id, write_policy, created_at, updated_at
            ) VALUES (%s, %s, 'record', %s, %s, %s, 'direct', %s, %s)
            ON CONFLICT (namespace, anchor_date)
                WHERE kind = 'record' AND deleted_at IS NULL
            DO NOTHING
            RETURNING *
            """,
            (namespace, note_id, title, anchor, commit_id, now, now),
        )
        inserted = await cur.fetchone()
    if inserted is None:
        raced = await fetch_note_by_ref(
            tx, namespace=namespace, ref=anchor.isoformat(), today=anchor
        )
        if raced is None:
            raise RpcError(409, "RECORD_CONFLICT", "Daily record changed")
        return raced
    await tx.execute(
        """
        INSERT INTO note_commits (
            namespace, commit_id, note_id, parent_commit_id,
            author, source, message, blocks_tree, created_at
        ) VALUES (%s, %s, %s, NULL, 'me', 'local', 'Init daily record',
                  '[]'::jsonb, %s)
        """,
        (namespace, commit_id, note_id, now),
    )
    created = serialize_note_row(inserted)
    await log_upsert(
        tx, namespace=namespace, entity_type="note", snapshot=created
    )
    return created


async def fetch_commit_blocks(
    conn,
    namespace: str,
    commit_id: str | None,
    *,
    note_id: str | None = None,
    strict: bool = False,
) -> list[dict]:
    if not commit_id:
        if strict:
            raise RpcError(404, "COMMIT_NOT_FOUND", "Commit not found")
        return []
    if note_id is not None:
        sql = (
            "SELECT blocks_tree FROM note_commits "
            "WHERE namespace = %s AND note_id = %s AND commit_id = %s"
        )
        args: tuple = (namespace, note_id, commit_id)
    else:
        sql = (
            "SELECT blocks_tree FROM note_commits "
            "WHERE namespace = %s AND commit_id = %s"
        )
        args = (namespace, commit_id)
    cursor = await conn.execute(sql, args)
    row = await cursor.fetchone()
    if row is None:
        if strict:
            raise RpcError(
                404, "COMMIT_NOT_FOUND", f"Commit not found: {commit_id}"
            )
        return []
    return list(row[0]) if row[0] else []


async def commit_note_blocks(tx, req: CommitRequest, now) -> tuple[dict, str]:
    locked = req.locked or await lock_note_for_update(
        tx, namespace=req.namespace, note_id=req.note["note_id"]
    )
    head = locked.get("head_commit_id")
    has_base = req.base_commit_id is not None
    stale_base = has_base and req.base_commit_id != head
    if stale_base and not req.allow_rebase:
        msg = f"Base commit {req.base_commit_id} behind HEAD {head}"
        raise RpcError(
            409, "COMMIT_CONFLICT", msg,
            hint="Fetch latest head_commit_id and re-apply patch.",
        )
    search_text = extract_search_text(locked, req.blocks)
    stored = await dehydrate_blocks(tx, req.namespace, req.blocks)
    commit_id = f"cmt_{uuid4().hex[:12]}"
    await tx.execute(
        """
        INSERT INTO note_commits (
            namespace, commit_id, note_id, parent_commit_id,
            author, source, message, milestone_tag, blocks_tree, created_at
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            req.namespace, commit_id, locked["note_id"], head, req.author,
            req.source, req.message, req.milestone_tag, Jsonb(stored), now,
        ),
    )
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            UPDATE notes
            SET head_commit_id = %s,
                search_text = %s,
                revision = revision + 1,
                updated_at = %s
            WHERE namespace = %s AND note_id = %s AND deleted_at IS NULL
            RETURNING *
            """,
            (commit_id, search_text, now, req.namespace, locked["note_id"]),
        )
        row = await cur.fetchone()
    if row is None:
        msg = f"Note missing: {locked['note_id']}"
        raise RpcError(404, NOTE_NOT_FOUND, msg)
    updated = serialize_note_row(row)
    await log_upsert(
        tx, namespace=req.namespace, entity_type="note", snapshot=updated
    )
    return updated, commit_id
