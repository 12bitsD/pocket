import asyncio
import base64
from dataclasses import dataclass
from hashlib import sha256
import os
from pathlib import Path
import re
from uuid import uuid4

from psycopg import Error as PgError

from .errors import RpcError
from .validators import require_text

ASSET_KINDS = frozenset({"image", "audio", "file"})
MAX_ASSET_BYTES = 10 * 1024 * 1024
MAX_BASE64_LEN = ((MAX_ASSET_BYTES + 2) // 3) * 4 + 1024
INVALID_ASSET = "INVALID_ASSET"
INVALID_MIME = "INVALID_MIME"
MIME_RE = re.compile(r"^[a-z0-9.+-]+/[a-z0-9.+-]+$")
UNSAFE_MIME_TOKENS = (
    "html",
    "svg",
    "xml",
    "javascript",
    "ecmascript",
    "pdf",
    "css",
    "multipart",
)


def sanitize_mime(raw: str) -> str:
    clean = str(raw or "").strip().lower().split(";", 1)[0].strip()
    if not MIME_RE.fullmatch(clean):
        raise RpcError(422, INVALID_MIME, "Invalid mime_type format")
    return clean


def _validate_kind_mime(kind: str, mime: str) -> None:
    if kind == "image" and not mime.startswith("image/"):
        raise RpcError(422, INVALID_MIME, "image asset requires image/* MIME")
    if kind == "audio" and not mime.startswith("audio/"):
        raise RpcError(422, INVALID_MIME, "audio asset requires audio/* MIME")


def safe_download_mime(mime: str) -> str:
    low = (mime or "").lower()
    if not MIME_RE.fullmatch(low) or any(t in low for t in UNSAFE_MIME_TOKENS):
        return "application/octet-stream"
    return low


def sanitize_filename(raw) -> str:
    name = Path(str(raw or "")).name
    cleaned = re.sub(r"[\x00-\x1f\x7f\"\\;]", "_", name).strip()
    return cleaned[:120]


def assets_base_dir(ctx) -> Path:
    return Path(ctx.settings.assets_dir or "/tmp/pocket-assets").resolve()


def resolve_safe_asset_path(
    ctx, *, namespace: str, storage_path: str
) -> Path | None:
    ns_root = (assets_base_dir(ctx) / namespace).resolve()
    raw = Path(storage_path)
    candidate = (raw if raw.is_absolute() else ns_root / raw).resolve()
    try:
        candidate.relative_to(ns_root)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


@dataclass(frozen=True)
class StoredAsset:
    sha256: str
    byte_size: int
    file_path: Path
    rel_name: str


@dataclass(frozen=True)
class UploadSpec:
    kind: str
    mime_type: str
    raw_b64: str
    transcript: str | None
    transcript_status: str


def _decode_and_store_asset(
    base_dir: Path, *, namespace: str, asset_id: str, raw_b64: str
) -> StoredAsset:
    if len(raw_b64) > MAX_BASE64_LEN:
        raise RpcError(422, "ASSET_TOO_LARGE", "Asset exceeds 10MB limit")
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except ValueError as exc:
        raise RpcError(422, "INVALID_BASE64", "Invalid base64 payload") from exc
    if len(raw_bytes) > MAX_ASSET_BYTES:
        raise RpcError(422, "ASSET_TOO_LARGE", "Asset exceeds 10MB limit")
    digest = sha256(raw_bytes).hexdigest()
    target_dir = base_dir / namespace
    target_dir.mkdir(parents=True, exist_ok=True)
    rel_name = f"{asset_id}_{digest[:8]}"
    file_path = target_dir / rel_name
    tmp_path = target_dir / f".{rel_name}.tmp"
    tmp_path.write_bytes(raw_bytes)
    os.replace(tmp_path, file_path)
    return StoredAsset(digest, len(raw_bytes), file_path, rel_name)


def _transcript_status(kind: str, transcript) -> str:
    if transcript:
        return "done"
    return "pending" if kind == "audio" else "none"


def _parse_upload_spec(params: dict) -> UploadSpec:
    kind = str(params.get("kind", "image"))
    if kind not in ASSET_KINDS:
        raise RpcError(422, INVALID_ASSET, "kind must be image|audio|file")
    mime = sanitize_mime(
        require_text(params.get("mime_type"), INVALID_MIME, "mime_type")
    )
    _validate_kind_mime(kind, mime)
    raw_b64 = require_text(
        params.get("data_base64"), INVALID_ASSET, "data_base64 required"
    )
    raw_tr = params.get("transcript")
    transcript = str(raw_tr)[:32000] if raw_tr is not None else None
    return UploadSpec(
        kind=kind,
        mime_type=mime,
        raw_b64=raw_b64,
        transcript=transcript,
        transcript_status=_transcript_status(kind, transcript),
    )


async def upload_asset(ctx, tx, identity, params: dict) -> dict:
    spec = _parse_upload_spec(params)
    asset_id = f"ast_{uuid4().hex[:10]}"
    stored = await asyncio.to_thread(
        _decode_and_store_asset,
        assets_base_dir(ctx),
        namespace=identity.namespace,
        asset_id=asset_id,
        raw_b64=spec.raw_b64,
    )
    row = dict(
        namespace=identity.namespace,
        asset_id=asset_id,
        kind=spec.kind,
        mime_type=spec.mime_type,
        filename=sanitize_filename(params.get("filename", "")),
        sha256=stored.sha256,
        byte_size=stored.byte_size,
        storage_path=stored.rel_name,
        transcript=spec.transcript,
        transcript_status=spec.transcript_status,
    )
    try:
        await tx.execute(
            """
            INSERT INTO note_assets (
                namespace, asset_id, kind, mime_type, filename,
                sha256, byte_size, storage_path, transcript, transcript_status
            ) VALUES (
                %(namespace)s, %(asset_id)s, %(kind)s, %(mime_type)s,
                %(filename)s, %(sha256)s, %(byte_size)s, %(storage_path)s,
                %(transcript)s, %(transcript_status)s
            )
            """,
            row,
        )
    except (PgError, OSError):
        stored.file_path.unlink(missing_ok=True)
        raise
    return dict(
        asset_id=asset_id,
        kind=spec.kind,
        mime_type=spec.mime_type,
        byte_size=stored.byte_size,
        url=f"/v1/assets/{asset_id}",
        transcript=spec.transcript,
        transcript_status=spec.transcript_status,
    )


async def transcribe_asset(ctx, tx, identity, params: dict) -> dict:
    _ = ctx
    aid = require_text(
        params.get("asset_id"), INVALID_ASSET, "asset_id required"
    )
    text = require_text(
        params.get("transcript"), "INVALID_TRANSCRIPT", "transcript required"
    )[:32000]
    cursor = await tx.execute(
        """
        UPDATE note_assets
        SET transcript = %s, transcript_status = 'done'
        WHERE namespace = %s AND asset_id = %s AND kind = 'audio'
        RETURNING asset_id
        """,
        (text, identity.namespace, aid),
    )
    if await cursor.fetchone() is None:
        raise RpcError(
            404, "ASSET_NOT_FOUND", f"Audio asset {aid} not found"
        )
    return dict(asset_id=aid, transcript=text, transcript_status="done")
