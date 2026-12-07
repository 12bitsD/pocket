from difflib import SequenceMatcher
import json
import re
from types import MappingProxyType

from .errors import RpcError
from .notes_blocks import (
    BLOB_BLOCK_KINDS,
    content_hash,
    normalize_block,
    normalize_blocks,
    safe_heading_level,
)

INVALID_PATCH = "INVALID_PATCH"
MAX_PATCH_OPS = 200
DIFF_TOKEN_RE = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9_]+|\s+|[^\s]")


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


def _match_heading_index(blocks: list[dict], needle: str) -> int:
    for idx, blk in enumerate(blocks):
        if (
            blk["kind"] == "heading"
            and blk.get("text", "").strip().lower() == needle
        ):
            return idx
    for idx, blk in enumerate(blocks):
        if blk["kind"] == "heading" and needle in blk.get("text", "").lower():
            return idx
    return -1


def _find_section_end(blocks: list[dict], section_title: str) -> int:
    needle = section_title.strip().lower()
    if not needle:
        raise RpcError(422, INVALID_PATCH, "section title must not be empty")
    start = _match_heading_index(blocks, needle)
    if start < 0:
        raise RpcError(
            404,
            "SECTION_NOT_FOUND",
            f"Section not found: {section_title}",
            hint="Use view=outline to inspect exact heading titles.",
        )
    start_level = safe_heading_level(blocks[start].get("props"))
    cursor = start + 1
    while cursor < len(blocks):
        blk = blocks[cursor]
        if (
            blk["kind"] == "heading"
            and safe_heading_level(blk.get("props")) <= start_level
        ):
            break
        cursor += 1
    return cursor


def _incoming_blocks(
    raw_op: dict, *, require_non_empty: bool = False
) -> list[dict]:
    incoming = raw_op.get("blocks")
    if incoming is None:
        incoming = [raw_op["block"]] if "block" in raw_op else []
    if not isinstance(incoming, list):
        raise RpcError(422, INVALID_PATCH, "op.blocks must be a list")
    if require_non_empty and not incoming:
        raise RpcError(422, INVALID_PATCH, "op requires at least one block")
    return [normalize_block(item) for item in incoming]


def _op_append(items: list[dict], raw_op: dict) -> list[dict]:
    normalized = _incoming_blocks(raw_op, require_non_empty=True)
    if raw_op.get("section") is not None:
        pos = _find_section_end(items, str(raw_op["section"]))
        return items[:pos] + normalized + items[pos:]
    return items + normalized


def _op_insert_after(items: list[dict], raw_op: dict) -> list[dict]:
    idx = _find_block_index(items, str(raw_op.get("after_id", "")))
    normalized = _incoming_blocks(raw_op, require_non_empty=True)
    return items[: idx + 1] + normalized + items[idx + 1 :]


def _op_replace(items: list[dict], raw_op: dict) -> list[dict]:
    target_id = str(raw_op.get("block_id", ""))
    idx = _find_block_index(items, target_id)
    raw_block = raw_op.get("block")
    if not isinstance(raw_block, dict):
        raise RpcError(422, INVALID_PATCH, "replace op requires block object")
    updated = normalize_block({**raw_block, "id": target_id})
    old_hash = (items[idx].get("props") or dict()).get("blob_hash")
    if (
        updated["kind"] in BLOB_BLOCK_KINDS
        and "content" not in updated
        and old_hash
        and "blob_hash" not in updated["props"]
    ):
        updated["props"]["blob_hash"] = old_hash
    return items[:idx] + [updated] + items[idx + 1 :]


def _op_replace_all(_items: list[dict], raw_op: dict) -> list[dict]:
    return normalize_blocks(_incoming_blocks(raw_op))


def _op_delete(items: list[dict], raw_op: dict) -> list[dict]:
    idx = _find_block_index(items, str(raw_op.get("block_id", "")))
    return items[:idx] + items[idx + 1 :]


def _op_move(items: list[dict], raw_op: dict) -> list[dict]:
    bid = str(raw_op.get("block_id", ""))
    src_idx = _find_block_index(items, bid)
    after_id = raw_op.get("after_id")
    if after_id and str(after_id) == bid:
        return items
    moved = items[src_idx]
    rest = items[:src_idx] + items[src_idx + 1 :]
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
    if len(ops) > MAX_PATCH_OPS:
        raise RpcError(
            422, INVALID_PATCH, f"ops exceeds limit of {MAX_PATCH_OPS}"
        )
    current = list(blocks)
    for op in ops:
        current = _apply_one_op(current, op)
    return normalize_blocks(current)


def word_diff_spans(old_text: str, new_text: str) -> list[dict]:
    old_parts = DIFF_TOKEN_RE.findall(old_text or "")
    new_parts = DIFF_TOKEN_RE.findall(new_text or "")
    matcher = SequenceMatcher(a=old_parts, b=new_parts)
    spans: list[dict] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            spans.append(dict(op="eq", text="".join(old_parts[i1:i2])))
        elif tag == "delete":
            spans.append(dict(op="del", text="".join(old_parts[i1:i2])))
        elif tag == "insert":
            spans.append(dict(op="add", text="".join(new_parts[j1:j2])))
        else:
            spans.append(dict(op="del", text="".join(old_parts[i1:i2])))
            spans.append(dict(op="add", text="".join(new_parts[j1:j2])))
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


def _common_order_ids(
    old_blocks: list[dict], new_blocks: list[dict]
) -> set[str]:
    new_ids = {b["id"] for b in new_blocks}
    old_seq = [b["id"] for b in old_blocks if b["id"] in new_ids]
    new_seq = [b["id"] for b in new_blocks if b["id"] in set(old_seq)]
    matcher = SequenceMatcher(a=old_seq, b=new_seq)
    return {
        bid
        for tag, i1, i2, _j1, _j2 in matcher.get_opcodes()
        if tag == "equal"
        for bid in old_seq[i1:i2]
    }


def diff_blocks(old_blocks: list[dict], new_blocks: list[dict]) -> list[dict]:
    old_map = {blk["id"]: (idx, blk) for idx, blk in enumerate(old_blocks)}
    new_map = {blk["id"]: (idx, blk) for idx, blk in enumerate(new_blocks)}
    in_order = _common_order_ids(old_blocks, new_blocks)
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
        elif bid not in in_order:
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


def _searchable_block_body(blk: dict) -> str:
    return "\n".join(
        str(blk.get(key) or "")
        for key in ("text", "caption", "summary", "content")
    )


def _quote_matches(
    blk: dict, *, quote: str, prefix: str, suffix: str, exact_ctx: bool
) -> bool:
    hay = _searchable_block_body(blk)
    if quote not in hay:
        return False
    if exact_ctx and (prefix or suffix):
        return f"{prefix}{quote}{suffix}" in hay
    return True


def _relocate_quote_block(
    blocks: list[dict], *, quote: str, prefix: str, suffix: str
) -> str | None:
    if prefix or suffix:
        for blk in blocks:
            if _quote_matches(
                blk, quote=quote, prefix=prefix, suffix=suffix, exact_ctx=True
            ):
                return blk["id"]
    for blk in blocks:
        if quote in _searchable_block_body(blk):
            return blk["id"]
    return None


def resolve_comment_anchor(comment: dict, current_blocks: list[dict]) -> dict:
    if comment.get("anchor_kind") == "doc":
        return dict(state="attached", block_id=None)
    target_id = comment.get("block_id")
    by_id = {blk["id"]: blk for blk in current_blocks}
    quote = comment.get("quote_exact", "")
    prefix = comment.get("quote_prefix", "")
    suffix = comment.get("quote_suffix", "")
    if target_id in by_id:
        blk = by_id[target_id]
        if not quote or _quote_matches(
            blk, quote=quote, prefix=prefix, suffix=suffix, exact_ctx=False
        ):
            return dict(state="attached", block_id=target_id)
        return dict(
            state="block_changed",
            block_id=target_id,
            quote_snapshot=quote,
        )
    if quote:
        found = _relocate_quote_block(
            current_blocks, quote=quote, prefix=prefix, suffix=suffix
        )
        if found is not None:
            return dict(state="relocated", block_id=found)
    return dict(
        state="orphaned",
        block_id=None,
        quote_snapshot=quote,
        origin_commit_id=comment.get("commit_id"),
    )
