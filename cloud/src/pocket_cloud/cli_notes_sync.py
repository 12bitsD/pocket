from contextlib import suppress
import json
import os
from pathlib import Path
import re

from .errors import CliError
from .notes_blocks import (
    BLOB_BLOCK_KINDS,
    BLOCK_ID_RE,
    content_hash,
    markdown_to_blocks,
)
from .notes_views import render_read_markdown

META_FILE = ".pocket-note.json"
PRESERVED_KINDS = frozenset(
    {"callout", "entry_stamp", "table", "media", "pocket_ref"}
)
CALLOUT_PREFIX_RE = re.compile(r"^\[!([A-Za-z]+)\]\s*")
STAMP_PREFIX_RE = re.compile(r"^\*\*[^*]*\*\*\s*`[^`]*`\s*")
EMPTY_PLACEHOLDER_RE = re.compile(r"^\[(media|pocket_ref)\s+[a-zA-Z0-9_-]+\]$")


def read_text_file(path_str: str) -> str:
    try:
        return Path(path_str).read_text(encoding="utf-8")
    except OSError as exc:
        raise CliError(f"Cannot read file {path_str}: {exc}") from exc


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, path)
    except (OSError, ValueError):
        with suppress(OSError):
            tmp.unlink(missing_ok=True)
        raise


def _safe_asset_path(
    base_dir: Path, *, subdir: str, bid: str, ext: str
) -> Path:
    if not BLOCK_ID_RE.fullmatch(str(bid)):
        raise CliError(f"Unsafe block id for asset path: {bid}")
    base_resolved = base_dir.resolve()
    root = (base_dir / subdir).resolve()
    target = (root / f"{bid}{ext}").resolve()
    try:
        root.relative_to(base_resolved)
        target.relative_to(root)
    except ValueError as exc:
        raise CliError(f"Asset path escapes directory: {bid}") from exc
    return target


def _asset_spec(kind: str) -> tuple[str, str] | None:
    if kind == "html_canvas":
        return "canvases", ".html"
    if kind == "whiteboard":
        return "boards", ".board.json"
    if kind == "diagram":
        return "diagrams", ".mmd"
    return None


def _build_blocks_meta(blocks: list[dict]) -> dict:
    return {
        b["id"]: {
            "kind": b["kind"],
            "width": b.get("width", "body"),
            "text": b.get("text", ""),
            "caption": b.get("caption", ""),
            "summary": b.get("summary", ""),
            "props": b.get("props", {}),
        }
        for b in blocks
    }


def _write_blob_assets(out_dir: Path, blocks: list[dict]) -> list[str]:
    exported: list[str] = []
    for blk in blocks:
        if "content" not in blk:
            continue
        spec = _asset_spec(blk["kind"])
        if spec is None:
            continue
        target = _safe_asset_path(
            out_dir, subdir=spec[0], bid=blk["id"], ext=spec[1]
        )
        _atomic_write_text(target, blk["content"])
        exported.append(str(target))
    return exported


def write_pull_dir(out_dir: Path, payload: dict) -> dict:
    note = payload["note"]
    blocks = payload.get("blocks", [])
    out_dir.mkdir(parents=True, exist_ok=True)
    exported = _write_blob_assets(out_dir, blocks)
    index_path = out_dir / "index.md"
    _atomic_write_text(
        index_path, render_read_markdown(note, blocks, with_anchors=True)
    )
    push_ref = (
        note.get("anchor_date")
        if note.get("head_commit_id") is None and note.get("anchor_date")
        else note["note_id"]
    )
    meta = dict(
        note_id=note["note_id"],
        ref=push_ref,
        title=note["title"],
        base_commit_id=note.get("head_commit_id"),
        blocks_meta=_build_blocks_meta(blocks),
    )
    _atomic_write_text(
        out_dir / META_FILE,
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
    )
    return dict(
        note_id=note["note_id"],
        base_commit_id=note.get("head_commit_id"),
        dir=str(out_dir),
        index=str(index_path),
        assets=exported,
    )


def _restore_blob_block(bid: str, saved: dict, src_dir: Path) -> dict:
    kind = saved["kind"]
    merged = dict(
        id=bid,
        kind=kind,
        width=saved.get("width", "wide"),
        caption=saved.get("caption", ""),
        summary=saved.get("summary", ""),
        props=dict(saved.get("props", {})),
    )
    spec = _asset_spec(kind)
    if spec is not None:
        asset_path = _safe_asset_path(
            src_dir, subdir=spec[0], bid=bid, ext=spec[1]
        )
        if asset_path.is_file():
            raw = asset_path.read_text(encoding="utf-8")
            merged["content"] = raw
            merged["props"]["blob_hash"] = content_hash(raw)
    return merged


def _restore_pulled_block(blk: dict, bmeta: dict, src_dir: Path) -> dict:
    bid = blk["id"]
    if bid not in bmeta:
        return blk
    saved = bmeta[bid]
    kind = saved["kind"]
    if kind in BLOB_BLOCK_KINDS:
        return _restore_blob_block(bid, saved, src_dir)
    out = dict(blk)
    out["width"] = saved.get("width", out.get("width", "body"))
    out["caption"] = saved.get("caption", out.get("caption", ""))
    out["summary"] = saved.get("summary", out.get("summary", ""))
    if kind in PRESERVED_KINDS:
        out["kind"] = kind
        out["props"] = dict(saved.get("props", {}))
        raw_text = str(out.get("text", ""))
        if kind == "callout":
            match = CALLOUT_PREFIX_RE.match(raw_text)
            if match:
                out["props"]["tone"] = match.group(1).lower()
                out["text"] = raw_text[match.end() :]
        elif kind == "entry_stamp":
            out["text"] = STAMP_PREFIX_RE.sub("", raw_text, count=1)
        elif EMPTY_PLACEHOLDER_RE.fullmatch(raw_text.strip()):
            out["text"] = saved.get("text", "")
    return out


def _strip_pulled_header(lines: list[str]) -> list[str]:
    if not lines or not lines[0].startswith("# "):
        return lines
    idx = 1
    while idx < len(lines) and not lines[idx].strip():
        idx += 1
    if idx < len(lines) and lines[idx].strip().startswith("<!-- note_id:"):
        return lines[idx + 1 :]
    return lines


def read_push_dir(src_dir: Path) -> tuple[dict, list[dict]]:
    meta_path = src_dir / META_FILE
    index_path = src_dir / "index.md"
    if not meta_path.is_file() or not index_path.is_file():
        raise CliError(f"Not a pulled pocket note directory: {src_dir}")
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CliError(f"Invalid {META_FILE}: {exc}") from exc
    if not isinstance(meta, dict) or not (
        meta.get("ref") or meta.get("note_id")
    ):
        raise CliError(f"Invalid {META_FILE}: missing note_id/ref")
    lines = _strip_pulled_header(read_text_file(str(index_path)).splitlines())
    blocks = markdown_to_blocks("\n".join(lines))
    raw_bmeta = meta.get("blocks_meta")
    bmeta = raw_bmeta if isinstance(raw_bmeta, dict) else dict()
    restored = [_restore_pulled_block(blk, bmeta, src_dir) for blk in blocks]
    return meta, restored


def update_pull_meta(
    src_dir: Path,
    *,
    note_id: str,
    commit_id: str | None,
    blocks: list[dict] | None = None,
) -> None:
    meta_path = src_dir / META_FILE
    if not meta_path.is_file():
        return
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CliError(f"Cannot update {META_FILE}: {exc}") from exc
    meta["note_id"] = note_id
    meta["ref"] = note_id
    if commit_id:
        meta["base_commit_id"] = commit_id
    if blocks is not None:
        meta["blocks_meta"] = _build_blocks_meta(blocks)
    _atomic_write_text(
        meta_path, json.dumps(meta, ensure_ascii=False, indent=2) + "\n"
    )
