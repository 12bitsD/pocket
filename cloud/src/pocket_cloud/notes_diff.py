from difflib import SequenceMatcher
import json
from types import MappingProxyType

from .errors import RpcError
from .notes_blocks import (
    BLOB_BLOCK_KINDS,
    content_hash,
    normalize_block,
    normalize_blocks,
)

INVALID_PATCH = "INVALID_PATCH"


def _safe_heading_level(blk: dict) -> int:
    raw = (blk.get("props") or dict()).get("level", 1)
    try:
        return max(1, min(3, int(raw)))
    except (TypeError, ValueError):
        return 1


def _find_block_index(blocks: list[dict], target_id: str) -> int:
    for idx, blk in enumerate(blocks):
        if blk["id"] == target_id:
            return idx
    raise RpcError(
        404,
        "BLOCK_NOT_FOUND",
        f"Block not found: {target_id}",
        hint="Read outline first (view=outline) to get current block IDs.",
    )


def _find_section_end(blocks: list[dict], section_title: str) -> int:
    needle = section_title.strip().lower()
    start = -1
    start_level = 1
    for idx, blk in enumerate(blocks):
        if blk["kind"] == "heading" and needle in blk.get("text", "").lower():
            start = idx
            start_level = _safe_heading_level(blk)
            break
    if start < 0:
        raise RpcError(
            404,
            "SECTION_NOT_FOUND",
            f"Section not found: {section_title}",
            hint="Use view=outline to inspect exact heading titles.",
        )
    cursor = start + 1
    while cursor < len(blocks):
        blk = blocks[cursor]
        level = _safe_heading_level(blk)
        if blk["kind"] == "heading" and level <= start_level:
            break
        cursor += 1
    return cursor


def _incoming_blocks(raw_op: dict) -> list[dict]:
    incoming = raw_op.get("blocks")
    if incoming is None:
        incoming = [raw_op["block"]] if "block" in raw_op else []
    if not isinstance(incoming, list):
        raise RpcError(422, INVALID_PATCH, "op.blocks must be a list")
    return [normalize_block(item) for item in incoming]


def _op_append(items: list[dict], raw_op: dict) -> list[dict]:
    normalized = _incoming_blocks(raw_op)
    if raw_op.get("section"):
        pos = _find_section_end(items, str(raw_op["section"]))
        return items[:pos] + normalized + items[pos:]
    return items + normalized


def _op_insert_after(items: list[dict], raw_op: dict) -> list[dict]:
    idx = _find_block_index(items, str(raw_op.get("after_id", "")))
    normalized = _incoming_blocks(raw_op)
    return items[: idx + 1] + normalized + items[idx + 1 :]


def _op_replace(items: list[dict], raw_op: dict) -> list[dict]:
    target_id = str(raw_op.get("block_id", ""))
    idx = _find_block_index(items, target_id)
    raw_block = raw_op.get("block")
    if not isinstance(raw_block, dict):
        raise RpcError(422, INVALID_PATCH, "replace op requires block object")
    updated = normalize_block({**raw_block, "id": target_id})
    return items[:idx] + [updated] + items[idx + 1 :]


def _op_replace_all(_items: list[dict], raw_op: dict) -> list[dict]:
    return normalize_blocks(_incoming_blocks(raw_op))


def _op_delete(items: list[dict], raw_op: dict) -> list[dict]:
    idx = _find_block_index(items, str(raw_op.get("block_id", "")))
    return items[:idx] + items[idx + 1 :]


def _op_move(items: list[dict], raw_op: dict) -> list[dict]:
    src_idx = _find_block_index(items, str(raw_op.get("block_id", "")))
    moved = items[src_idx]
    rest = items[:src_idx] + items[src_idx + 1 :]
    after_id = raw_op.get("after_id")
    if not after_id:
        return [moved] + rest
    dst_idx = _find_block_index(rest, str(after_id))
    return rest[: dst_idx + 1] + [moved] + rest[dst_idx + 1 :]


PATCH_HANDLERS = MappingProxyType(
    {
        "append": _op_append,
        "insert_after": _op_insert_after,
        "replace": _op_replace,
        "replace_all": _op_replace_all,
        "delete": _op_delete,
        "move": _op_move,
    }
)


def _apply_one_op(blocks: list[dict], raw_op: dict) -> list[dict]:
    if not isinstance(raw_op, dict):
        raise RpcError(422, INVALID_PATCH, "Each patch op must be an object")
    handler = PATCH_HANDLERS.get(raw_op.get("op"))
    if handler is None:
        raise RpcError(
            422, INVALID_PATCH, f"Unknown patch op: {raw_op.get('op')}"
        )
    return handler(list(blocks), raw_op)


def apply_patch_ops(blocks: list[dict], ops: list) -> list[dict]:
    if not isinstance(ops, list) or not ops:
        raise RpcError(422, INVALID_PATCH, "ops must be a non-empty list")
    current = list(blocks)
    for op in ops:
        current = _apply_one_op(current, op)
    return normalize_blocks(current)


def word_diff_spans(old_text: str, new_text: str) -> list[dict]:
    old_parts = old_text.split(" ")
    new_parts = new_text.split(" ")
    matcher = SequenceMatcher(a=old_parts, b=new_parts)
    spans: list[dict] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            spans.append(dict(op="eq", text=" ".join(old_parts[i1:i2])))
        elif tag == "delete":
            spans.append(dict(op="del", text=" ".join(old_parts[i1:i2])))
        elif tag == "insert":
            spans.append(dict(op="add", text=" ".join(new_parts[j1:j2])))
        else:
            spans.append(dict(op="del", text=" ".join(old_parts[i1:i2])))
            spans.append(dict(op="add", text=" ".join(new_parts[j1:j2])))
    return spans


def _block_signature(blk: dict) -> tuple:
    props = dict(blk.get("props") or dict())
    raw_content = blk.get("content")
    digest = (
        content_hash(str(raw_content))
        if raw_content is not None
        else props.get("blob_hash")
    )
    props.pop("blob_hash", None)
    return (
        blk.get("kind"),
        blk.get("width"),
        blk.get("text", ""),
        blk.get("caption", ""),
        blk.get("summary", ""),
        digest,
        json.dumps(props, sort_keys=True, ensure_ascii=False),
    )


def diff_blocks(old_blocks: list[dict], new_blocks: list[dict]) -> list[dict]:
    old_map = {blk["id"]: (idx, blk) for idx, blk in enumerate(old_blocks)}
    new_map = {blk["id"]: (idx, blk) for idx, blk in enumerate(new_blocks)}
    changes: list[dict] = []
    for idx, blk in enumerate(new_blocks):
        bid = blk["id"]
        if bid not in old_map:
            changes.append(dict(op="added", block_id=bid, index=idx, after=blk))
            continue
        old_idx, old_blk = old_map[bid]
        if _block_signature(old_blk) != _block_signature(blk):
            entry = dict(
                op="modified",
                block_id=bid,
                index=idx,
                before=old_blk,
                after=blk,
            )
            if blk["kind"] not in BLOB_BLOCK_KINDS:
                entry["spans"] = word_diff_spans(
                    old_blk.get("text", ""), blk.get("text", "")
                )
            changes.append(entry)
        elif old_idx != idx:
            changes.append(
                dict(
                    op="moved",
                    block_id=bid,
                    from_index=old_idx,
                    to_index=idx,
                )
            )
    for old_idx, old_blk in enumerate(old_blocks):
        if old_blk["id"] not in new_map:
            changes.append(
                dict(
                    op="removed",
                    block_id=old_blk["id"],
                    index=old_idx,
                    before=old_blk,
                )
            )
    return changes


def resolve_comment_anchor(comment: dict, current_blocks: list[dict]) -> dict:
    if comment.get("anchor_kind") == "doc":
        return dict(state="attached", block_id=None)
    target_id = comment.get("block_id")
    by_id = {blk["id"]: blk for blk in current_blocks}
    quote = comment.get("quote_exact", "")
    if target_id in by_id:
        blk = by_id[target_id]
        if not quote or quote in blk.get("text", ""):
            return dict(state="attached", block_id=target_id)
        return dict(
            state="block_changed",
            block_id=target_id,
            quote_snapshot=quote,
        )
    if quote:
        for blk in current_blocks:
            if quote in blk.get("text", ""):
                return dict(state="relocated", block_id=blk["id"])
    return dict(
        state="orphaned",
        block_id=None,
        quote_snapshot=quote,
        origin_commit_id=comment.get("commit_id"),
    )
