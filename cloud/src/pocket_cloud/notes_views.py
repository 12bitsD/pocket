import json
import re

from .notes_blocks import BLOB_BLOCK_KINDS, safe_heading_level

BACKTICK_RUN_RE = re.compile(r"`+")


def _fence_for(text: str) -> str:
    runs = [len(m.group(0)) for m in BACKTICK_RUN_RE.finditer(text or "")]
    return "`" * max(3, (max(runs) + 1) if runs else 3)


def _clean_inline(raw: str) -> str:
    return " ".join(str(raw or "").replace('"', "'").split())


def _format_canvas_block(block: dict, *, include_raw: bool) -> str:
    kind = block["kind"]
    title = _clean_inline((block.get("props") or dict()).get("title", kind))
    summary = _clean_inline(block.get("summary") or block.get("caption") or "")
    if not include_raw:
        return f'[{kind} {block["id"]}: "{title}" | summary: {summary}]'
    tag = "html:canvas" if kind == "html_canvas" else kind
    raw = block.get("content", "")
    fence = _fence_for(raw)
    return f"{fence}{tag}\n{raw}\n{fence}"


def _quote_lines(text: str) -> list[str]:
    return [f"> {ln}" if ln else ">" for ln in (text.splitlines() or [""])]


def _format_callout(block: dict, props: dict) -> str:
    tone = str(props.get("tone", "note")).upper()
    lines = block.get("text", "").splitlines() or [""]
    first = f"> [!{tone}] {lines[0]}".rstrip()
    tail = [f"> {ln}" if ln else ">" for ln in lines[1:]]
    return "\n".join([first, *tail])


_STRUCTURED_FORMATTERS = {
    "heading": lambda b, p: (
        f"{'#' * safe_heading_level(p)} {b.get('text', '')}"
    ),
    "divider": lambda _b, _p: "---",
    "quote": lambda b, _p: "\n".join(_quote_lines(b.get("text", ""))),
    "callout": _format_callout,
    "code": lambda b, p: (
        f"{_fence_for(b.get('text', ''))}{p.get('lang', '')}\n"
        f"{b.get('text', '')}\n{_fence_for(b.get('text', ''))}"
    ),
    "math": lambda b, _p: f"$$\n{b.get('text', '')}\n$$",
    "events": lambda b, p: (
        f"**日程 · {_clean_inline(b.get('text') or p.get('range', 'today'))}**"
    ),
}


def _format_structured_block(kind: str, block: dict, props: dict) -> str | None:
    fn = _STRUCTURED_FORMATTERS.get(kind)
    return fn(block, props) if fn else None


def _format_block_line(block: dict, *, include_raw: bool) -> str:
    kind = block["kind"]
    props = block.get("props") or dict()
    rendered = _format_structured_block(kind, block, props)
    if rendered is not None:
        return rendered
    if kind == "entry_stamp":
        stamp = props.get("time", "")
        author = props.get("author", "me")
        prefix = f"**{stamp}** " if stamp else ""
        tag = f"`{author}` " if author else ""
        return f"{prefix}{tag}{block.get('text', '')}".strip()
    if kind in BLOB_BLOCK_KINDS:
        return _format_canvas_block(block, include_raw=include_raw)
    text = str(block.get("text", ""))
    if kind in ("media", "pocket_ref") and not text.strip():
        return f"[{kind} {block['id']}]"
    return text


def render_read_markdown(
    note: dict, blocks: list[dict], *, with_anchors: bool = True
) -> str:
    raw_title = note.get("title") or note.get("anchor_date") or note["note_id"]
    title = " ".join(str(raw_title).replace("-->", "").split())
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


def _outline_preview(blk: dict) -> str:
    props = blk.get("props") or dict()
    raw = (
        blk.get("summary")
        or blk.get("caption")
        or blk.get("text")
        or props.get("title")
        or props.get("filename")
        or props.get("entity_id")
        or ""
    )
    clean = " ".join(str(raw).split())
    return clean if len(clean) <= 80 else f"{clean[:79]}…"


def render_outline(note: dict, blocks: list[dict]) -> dict:
    items = []
    for idx, blk in enumerate(blocks):
        entry = dict(
            index=idx,
            id=blk["id"],
            kind=blk["kind"],
            width=blk.get("width", "body"),
            preview=_outline_preview(blk),
        )
        if blk["kind"] == "heading":
            entry["level"] = safe_heading_level(blk.get("props"))
        items.append(entry)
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


def _extract_whiteboard_labels(raw_content: str) -> list[str]:
    try:
        scene = json.loads(raw_content)
    except ValueError:
        return []
    elements = scene.get("elements") if isinstance(scene, dict) else None
    if not isinstance(elements, list):
        return []
    return [
        str(el["label"])
        for el in elements
        if isinstance(el, dict) and el.get("label")
    ]


def extract_search_text(note: dict, blocks: list[dict]) -> str:
    chunks = [
        note.get("title", ""),
        note.get("slug") or "",
        note.get("summary", ""),
        note.get("collection", ""),
        " ".join(note.get("tags") or []),
    ]
    for blk in blocks:
        props = blk.get("props") or dict()
        chunks.extend(
            (
                blk.get("text", ""),
                blk.get("caption", ""),
                blk.get("summary", ""),
                str(props.get("title") or ""),
                str(props.get("author") or ""),
                str(props.get("transcript") or ""),
            )
        )
        if blk.get("kind") == "whiteboard" and blk.get("content"):
            chunks.extend(_extract_whiteboard_labels(str(blk["content"])))
    return " ".join(part for part in chunks if part).strip()
