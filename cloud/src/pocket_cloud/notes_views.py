from .notes_blocks import BLOB_BLOCK_KINDS


def _format_canvas_block(block: dict, *, include_raw: bool) -> str:
    kind = block["kind"]
    title = (block.get("props") or dict()).get("title", kind)
    summary = block.get("summary") or block.get("caption") or ""
    if not include_raw:
        return f'[{kind} {block["id"]}: "{title}" | summary: {summary}]'
    tag = "html:canvas" if kind == "html_canvas" else kind
    raw = block.get("content", "")
    return f"```{tag}\n{raw}\n```"


def _safe_heading_level(props: dict) -> int:
    try:
        return max(1, min(3, int(props.get("level", 1))))
    except (TypeError, ValueError):
        return 1


def _format_structured_block(kind: str, block: dict, props: dict) -> str | None:
    if kind == "heading":
        return f"{'#' * _safe_heading_level(props)} {block.get('text', '')}"
    if kind == "divider":
        return "---"
    if kind == "quote":
        return "\n".join(
            f"> {ln}" for ln in block.get("text", "").splitlines()
        )
    if kind == "callout":
        tone = props.get("tone", "note")
        return f"> [!{tone.upper()}] {block.get('text', '')}"
    if kind == "code":
        return f"```{props.get('lang', '')}\n{block.get('text', '')}\n```"
    if kind == "math":
        return f"$$\n{block.get('text', '')}\n$$"
    return None


def _format_block_line(block: dict, *, include_raw: bool) -> str:
    kind = block["kind"]
    props = block.get("props") or dict()
    rendered = _format_structured_block(kind, block, props)
    if rendered is not None:
        return rendered
    if kind == "entry_stamp":
        stamp = props.get("time", "")
        author = props.get("author", "me")
        return f"**{stamp}** `{author}` {block.get('text', '')}".strip()
    if kind in BLOB_BLOCK_KINDS:
        return _format_canvas_block(block, include_raw=include_raw)
    text = str(block.get("text", ""))
    if kind in ("media", "pocket_ref") and not text.strip():
        return f"[{kind} {block['id']}]"
    return text


def render_read_markdown(
    note: dict, blocks: list[dict], *, with_anchors: bool = True
) -> str:
    title = note.get("title") or note.get("anchor_date") or note["note_id"]
    header = [
        f"# {title}",
        f"<!-- note_id:{note['note_id']} commit:{note.get('head_commit_id')}"
        f" policy:{note.get('write_policy', 'direct')} -->",
        "",
    ]
    parts: list[str] = ["\n".join(header).rstrip()]
    for blk in blocks:
        body = _format_block_line(blk, include_raw=False)
        if with_anchors:
            parts.append(f"<!-- blk:{blk['id']} -->\n{body}")
        else:
            parts.append(body)
    return "\n\n".join(parts).strip() + "\n"


def render_outline(note: dict, blocks: list[dict]) -> dict:
    items = []
    for idx, blk in enumerate(blocks):
        preview = (
            blk.get("summary")
            or blk.get("caption")
            or blk.get("text")
            or (blk.get("props") or dict()).get("title", "")
        )
        clean = " ".join(str(preview).split())
        items.append(
            dict(
                index=idx,
                id=blk["id"],
                kind=blk["kind"],
                width=blk.get("width", "body"),
                preview=clean[:80],
            )
        )
    return dict(
        note_id=note["note_id"],
        kind=note["kind"],
        title=note["title"],
        slug=note.get("slug"),
        anchor_date=note.get("anchor_date"),
        head_commit_id=note.get("head_commit_id"),
        write_policy=note.get("write_policy", "direct"),
        tags=note.get("tags", []),
        block_count=len(blocks),
        blocks=items,
    )


def extract_search_text(note: dict, blocks: list[dict]) -> str:
    chunks = [
        note.get("title", ""),
        note.get("summary", ""),
        note.get("collection", ""),
        " ".join(note.get("tags") or []),
    ]
    for blk in blocks:
        chunks.append(blk.get("text", ""))
        chunks.append(blk.get("caption", ""))
        chunks.append(blk.get("summary", ""))
        title = (blk.get("props") or dict()).get("title")
        if title:
            chunks.append(str(title))
    return " ".join(part for part in chunks if part).strip()
