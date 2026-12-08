from psycopg.rows import dict_row

from .calendar_svc import list_events
from .notes_auth import (
    load_agent_acl_rules,
    note_allowed_by_rules,
    parse_limit,
)
from .notes_blobs import hydrate_blocks
from .notes_comments import list_comments
from .notes_diff import diff_blocks
from .notes_proposals import serialize_proposal
from .notes_read_svc import get_note
from .notes_store import (
    fetch_commit_blocks,
    parse_semantic_date,
    serialize_note_row,
)

NOTE_COLS = (
    "n.note_id, n.kind, n.slug, n.title, n.anchor_date, n.collection, "
    "n.tags, n.summary, n.head_commit_id, n.write_policy, n.pinned, "
    "n.revision, n.created_at, n.updated_at"
)
EXCERPT_KINDS = (
    "paragraph", "heading", "quote", "list", "callout", "entry_stamp"
)


def _excerpt_sql() -> str:
    kinds = ",".join(f"'{k}'" for k in EXCERPT_KINDS)
    return (
        "COALESCE(jsonb_array_length(c.blocks_tree), 0) AS block_count, "
        "(SELECT left(b->>'text', 200) FROM jsonb_array_elements("
        "COALESCE(c.blocks_tree, '[]'::jsonb)) b "
        f"WHERE b->>'kind' IN ({kinds}) "
        "AND COALESCE(b->>'text', '') <> '' LIMIT 1) AS excerpt"
    )


async def _list_workspace_notes(conn, identity, params, rules) -> list[dict]:
    limit = parse_limit(params.get("limit"), default=100, maximum=200)
    fetch_n = min(limit * 4, 500) if rules else limit
    sql = (
        f"SELECT {NOTE_COLS}, {_excerpt_sql()} FROM notes n "
        "LEFT JOIN note_commits c ON c.namespace = n.namespace "
        "AND c.commit_id = n.head_commit_id "
        "WHERE n.namespace = %s AND n.deleted_at IS NULL "
        "ORDER BY n.pinned DESC, n.updated_at DESC, n.note_id ASC LIMIT %s"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, (identity.namespace, fetch_n))
        rows = await cur.fetchall()
    notes = []
    for row in rows:
        meta = serialize_note_row(row)
        meta["block_count"] = int(row["block_count"])
        meta["excerpt"] = (row["excerpt"] or "").strip()
        if note_allowed_by_rules(rules, meta, "read"):
            notes.append(meta)
    return notes[:limit]


async def _list_workspace_proposals(conn, identity, rules) -> list[dict]:
    sql = (
        "SELECT p.*, n.slug AS _slug, n.collection AS _col, n.tags AS _tags, "
        "c.blocks_tree AS _cur_tree "
        "FROM note_proposals p "
        "JOIN notes n ON n.namespace = p.namespace AND n.note_id = p.note_id "
        "LEFT JOIN note_commits c ON c.namespace = n.namespace "
        "AND c.commit_id = n.head_commit_id "
        "WHERE p.namespace = %s AND p.status = 'open' AND n.deleted_at IS NULL "
        "ORDER BY p.created_at DESC LIMIT 50"
    )
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(sql, (identity.namespace,))
        rows = await cur.fetchall()
    items = []
    for row in rows:
        meta = dict(
            note_id=row["note_id"], slug=row["_slug"],
            collection=row["_col"], tags=list(row["_tags"] or []),
        )
        if not note_allowed_by_rules(rules, meta, "read"):
            continue
        prop = serialize_proposal(row)
        cur_blocks = list(row["_cur_tree"] or [])
        prop["diff"] = diff_blocks(cur_blocks, prop["preview_tree"])
        items.append(prop)
    return items


def _meta_matches(meta: dict, ref: str, sem_date) -> bool:
    if sem_date is not None:
        return (
            meta["kind"] == "record"
            and meta["anchor_date"] == sem_date.isoformat()
        )
    return meta["note_id"] == ref or meta.get("slug") == ref


def _match_active_meta(notes: list[dict], ref: str, today) -> dict | None:
    sem_date = parse_semantic_date(ref, today)
    for meta in notes:
        if _meta_matches(meta, ref, sem_date):
            return meta
    return None


async def _load_active_note(ctx, conn, identity, req: dict) -> dict | None:
    ref = req["ref"]
    if not isinstance(ref, str) or not ref.strip():
        return None
    clean = ref.strip()
    meta = _match_active_meta(req["notes"], clean, ctx.clock().date())
    if meta is None:
        return await get_note(
            ctx, conn, identity, dict(ref=clean, view="blocks")
        )
    raw = await fetch_commit_blocks(
        conn, identity.namespace, meta["head_commit_id"],
        note_id=meta["note_id"],
    )
    blocks = await hydrate_blocks(conn, identity.namespace, raw)
    return dict(note=meta, blocks=blocks)


async def _workspace_events(ctx, conn, identity) -> list[dict]:
    if "*" not in identity.scopes and "event.read" not in identity.scopes:
        return []
    day = ctx.clock().date().isoformat()
    res = await list_events(
        ctx, conn, identity, dict(start_date=day, end_date=day)
    )
    return res["events"]


async def get_note_workspace(ctx, conn, identity, params: dict) -> dict:
    rules = await load_agent_acl_rules(conn, identity)
    notes = await _list_workspace_notes(conn, identity, params, rules)
    proposals = await _list_workspace_proposals(conn, identity, rules)
    cmts = await list_comments(ctx, conn, identity, dict(status="open"))
    events = await _workspace_events(ctx, conn, identity)
    req = dict(notes=notes, ref=params.get("active_ref"))
    active = await _load_active_note(ctx, conn, identity, req)
    cur = await conn.execute(
        "SELECT COALESCE(MAX(seq), 0) FROM sync_log WHERE namespace = %s",
        (identity.namespace,),
    )
    sync_seq = int((await cur.fetchone())[0])
    return dict(
        notes=notes,
        events=events,
        comments=cmts["comments"],
        proposals=proposals,
        active_note=active,
        sync_seq=sync_seq,
        server_time=ctx.clock().isoformat(),
    )
