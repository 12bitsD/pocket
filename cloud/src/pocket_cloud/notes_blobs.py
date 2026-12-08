from .errors import RpcError
from .notes_blocks import BLOB_BLOCK_KINDS, BLOB_KIND_MAP, content_hash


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
