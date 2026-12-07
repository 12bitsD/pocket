from dataclasses import dataclass
from datetime import date, timedelta
from types import MappingProxyType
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

PERM_RANK = MappingProxyType(
    {"read": 1, "append": 2, "propose": 3, "write": 4}
)
ISO_DATE_LEN = 10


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


async def dehydrate_blocks(
    tx, namespace: str, blocks: list[dict]
) -> list[dict]:
    stored: list[dict] = []
    for raw in blocks:
        blk = dict(raw)
        props = dict(blk.get("props") or dict())
        raw_content = blk.pop("content", None)
        if blk["kind"] in BLOB_BLOCK_KINDS and raw_content is not None:
            blob_kind = BLOB_KIND_MAP[blk["kind"]]
            digest = await store_blob(
                tx, namespace=namespace, kind=blob_kind, content=raw_content
            )
            props["blob_hash"] = digest
        blk["props"] = props
        stored.append(blk)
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


async def hydrate_blocks(
    conn, namespace: str, blocks: list[dict], *, block_id: str | None = None
) -> list[dict]:
    needed = []
    for blk in blocks:
        if block_id is not None and blk["id"] != block_id:
            continue
        blob_hash = (blk.get("props") or dict()).get("blob_hash")
        if blob_hash:
            needed.append(blob_hash)
    blobs = await load_blobs_map(conn, namespace, needed)
    out: list[dict] = []
    for blk in blocks:
        copy = dict(blk)
        blob_hash = (copy.get("props") or dict()).get("blob_hash")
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


async def fetch_note_by_ref(
    conn, *, namespace: str, ref: str, today: date
) -> dict | None:
    sem_date = parse_semantic_date(ref, today)
    async with conn.cursor(row_factory=dict_row) as cur:
        if sem_date is not None:
            await cur.execute(
                """
                SELECT * FROM notes
                WHERE namespace = %s AND kind = 'record'
                  AND anchor_date = %s AND deleted_at IS NULL
                """,
                (namespace, sem_date),
            )
        else:
            await cur.execute(
                """
                SELECT * FROM notes
                WHERE namespace = %s AND deleted_at IS NULL
                  AND (note_id = %s OR slug = %s)
                LIMIT 1
                """,
                (namespace, ref, ref),
            )
        row = await cur.fetchone()
    return serialize_note_row(row) if row is not None else None


async def ensure_daily_record(
    tx, namespace: str, anchor: date, now
) -> dict:
    existing = await fetch_note_by_ref(
        tx, namespace=namespace, ref=anchor.isoformat(), today=anchor
    )
    if existing is not None:
        return existing
    note_id = f"rec_{anchor.strftime('%Y%m%d')}_{uuid4().hex[:4]}"
    title = f"{anchor.isoformat()} Record"
    commit_id = f"cmt_{uuid4().hex[:12]}"
    await tx.execute(
        """
        INSERT INTO notes (
            namespace, note_id, kind, title, anchor_date,
            head_commit_id, write_policy, created_at, updated_at
        ) VALUES (%s, %s, 'record', %s, %s, %s, 'direct', %s, %s)
        """,
        (namespace, note_id, title, anchor, commit_id, now, now),
    )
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
    return await fetch_note_by_ref(
        tx, namespace=namespace, ref=note_id, today=anchor
    )


async def fetch_commit_blocks(
    conn, namespace: str, commit_id: str | None
) -> list[dict]:
    if not commit_id:
        return []
    cursor = await conn.execute(
        """
        SELECT blocks_tree FROM note_commits
        WHERE namespace = %s AND commit_id = %s
        """,
        (namespace, commit_id),
    )
    row = await cursor.fetchone()
    return list(row[0]) if row is not None and row[0] else []


def _acl_matches_note(row: dict, note: dict) -> bool:
    scope = row["scope_kind"]
    val = row["scope_value"]
    if scope == "all":
        return True
    if scope == "note":
        return val == note["note_id"] or val == note.get("slug")
    if scope == "collection":
        return bool(val) and val == note.get("collection")
    if scope == "tag":
        return val in (note.get("tags") or [])
    return False


async def check_note_acl(
    conn, identity, note: dict, required_perm: str
) -> None:
    if "*" in identity.scopes:
        return
    agent_id = identity.label
    cursor = await conn.execute(
        """
        SELECT scope_kind, scope_value, permission FROM note_acl
        WHERE namespace = %s AND agent_id = %s
        """,
        (identity.namespace, agent_id),
    )
    rows = await cursor.fetchall()
    if not rows:
        return
    need = PERM_RANK[required_perm]
    for scope_kind, scope_value, perm in rows:
        rule = dict(scope_kind=scope_kind, scope_value=scope_value)
        if _acl_matches_note(rule, note) and PERM_RANK.get(perm, 0) >= need:
            return
    raise RpcError(
        403,
        "NOTE_ACL_DENIED",
        f"Agent {agent_id} lacks '{required_perm}' permission on this note",
        hint="Ask the owner to grant access via note.acl.set.",
    )


def enforce_write_policy(identity, note: dict) -> None:
    policy = note.get("write_policy", "direct")
    if identity.source != "agent" and "*" in identity.scopes:
        return
    if policy in ("review", "locked"):
        raise RpcError(
            403,
            "DOC_LOCKED",
            f"Document write_policy is '{policy}'; direct commits disabled.",
            hint="Re-run with --propose or POST /v1/notes/{ref}/proposals.",
        )


async def commit_note_blocks(tx, req: CommitRequest, now) -> tuple[dict, str]:
    head = req.note.get("head_commit_id")
    conflict = req.base_commit_id and req.base_commit_id != head
    if conflict and not req.allow_rebase:
        raise RpcError(
            409,
            "COMMIT_CONFLICT",
            f"Base commit {req.base_commit_id} behind HEAD {head}",
            hint="Fetch latest head_commit_id and re-apply patch.",
        )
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
            req.namespace,
            commit_id,
            req.note["note_id"],
            head,
            req.author,
            req.source,
            req.message,
            req.milestone_tag,
            Jsonb(stored),
            now,
        ),
    )
    search_text = extract_search_text(req.note, stored)
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            UPDATE notes
            SET head_commit_id = %s,
                search_text = %s,
                revision = revision + 1,
                updated_at = %s
            WHERE namespace = %s AND note_id = %s
            RETURNING *
            """,
            (commit_id, search_text, now, req.namespace, req.note["note_id"]),
        )
        updated = serialize_note_row(await cur.fetchone())
    await log_upsert(
        tx, namespace=req.namespace, entity_type="note", snapshot=updated
    )
    return updated, commit_id
