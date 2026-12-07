"""Terminal presentation formatters for Pocket Notes & Skill responses."""

import json


def _format_outline_text(data: dict) -> str:
    title = data.get("title") or data.get("note_id", "")
    meta_parts = [
        p
        for p in (
            data.get("note_id"),
            data.get("head_commit_id"),
            data.get("write_policy"),
        )
        if p
    ]
    header = f"# {title}"
    if meta_parts:
        header += f" ({' · '.join(str(p) for p in meta_parts)})"
    lines = [header]
    for blk in data["blocks"]:
        lines.append(
            f"- {blk.get('id', '')} [{blk.get('kind', '')}] "
            f"{blk.get('preview', '')}"
        )
    return "\n".join(lines) + "\n"


def _format_raw_block(blk: dict) -> str:
    raw = str(blk.get("content") or blk.get("text") or "")
    return raw if raw.endswith("\n") else f"{raw}\n"


def format_notes_output(data) -> str | None:
    if not isinstance(data, dict):
        return None
    if "markdown" in data:
        return str(data["markdown"])
    if "skill_markdown" in data:
        return str(data["skill_markdown"])
    if isinstance(data.get("block"), dict):
        return _format_raw_block(data["block"])
    if "block_count" in data and isinstance(data.get("blocks"), list):
        return _format_outline_text(data)
    structured = ("commits", "changes", "proposals", "events")
    if len(data) > 1 and any(k in data for k in structured):
        return json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    return None
