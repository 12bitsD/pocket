from hashlib import sha256
import re
from types import MappingProxyType
from uuid import uuid4

from .errors import RpcError

BLOCK_KINDS = frozenset(
    {
        "heading",
        "paragraph",
        "quote",
        "callout",
        "list",
        "code",
        "math",
        "table",
        "divider",
        "entry_stamp",
        "media",
        "pocket_ref",
        "html_canvas",
        "diagram",
        "whiteboard",
    }
)
BLOCK_WIDTHS = frozenset({"body", "outset", "wide"})
BLOB_BLOCK_KINDS = frozenset({"html_canvas", "whiteboard", "diagram"})
WRITE_POLICIES = frozenset({"direct", "review", "locked"})
NOTE_KINDS = frozenset({"record", "doc"})
ACL_SCOPES = frozenset({"all", "collection", "tag", "note"})
ACL_PERMS = frozenset({"read", "append", "propose", "write"})
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9/_-]{0,79}$")
ANCHOR_RE = re.compile(r"^<!--\s*blk:([a-zA-Z0-9_-]{1,40})\s*-->$")
HEADING_RE = re.compile(r"^(#{1,3})\s+(.*)$")
FENCE_RE = re.compile(r"^```([a-zA-Z0-9_:.-]*)\s*$")
LIST_RE = re.compile(r"^(\s*[-*+]|\s*\d+\.)\s+")

BLOB_KIND_MAP = MappingProxyType(
    {
        "html_canvas": "html",
        "whiteboard": "whiteboard",
        "diagram": "diagram",
    }
)


def new_block_id() -> str:
    return f"blk_{uuid4().hex[:8]}"


def content_hash(raw: str) -> str:
    return "sha256:" + sha256(raw.encode("utf-8")).hexdigest()


def normalize_block(raw: dict) -> dict:
    if not isinstance(raw, dict):
        raise RpcError(422, "INVALID_BLOCK", "Each block must be an object")
    kind = raw.get("kind")
    if kind not in BLOCK_KINDS:
        raise RpcError(422, "INVALID_BLOCK", f"Unknown block kind: {kind}")
    width = raw.get("width", "body")
    if width not in BLOCK_WIDTHS:
        raise RpcError(422, "INVALID_BLOCK", f"Invalid block width: {width}")
    bid = raw.get("id")
    if not isinstance(bid, str) or not bid.strip():
        bid = new_block_id()
    props = raw.get("props")
    if props is None:
        props = dict()
    if not isinstance(props, dict):
        raise RpcError(422, "INVALID_BLOCK", "block.props must be an object")
    block = dict(
        id=bid.strip(),
        kind=kind,
        width=width,
        text=str(raw.get("text", "")),
        caption=str(raw.get("caption", "")),
        summary=str(raw.get("summary", "")),
        props=dict(props),
    )
    if "content" in raw and raw["content"] is not None:
        block["content"] = str(raw["content"])
    return block


def normalize_blocks(raw_blocks: list) -> list[dict]:
    if not isinstance(raw_blocks, list):
        raise RpcError(422, "INVALID_BLOCKS", "blocks must be a list")
    seen: set[str] = set()
    result: list[dict] = []
    for item in raw_blocks:
        blk = normalize_block(item)
        if blk["id"] in seen:
            blk["id"] = new_block_id()
        seen.add(blk["id"])
        result.append(blk)
    return result


def _make_text_block(
    *, kind: str, text: str, bid: str | None = None, props: dict | None = None
) -> dict:
    return normalize_block(
        dict(id=bid or new_block_id(), kind=kind, text=text, props=props or {})
    )


def _consume_fenced(
    lines: list[str], start: int, lang: str, bid: str | None
) -> tuple[dict, int]:
    body: list[str] = []
    idx = start + 1
    while idx < len(lines) and lines[idx].strip() != "```":
        body.append(lines[idx])
        idx += 1
    next_idx = idx + 1 if idx < len(lines) else idx
    joined = "\n".join(body)
    if lang in ("html:canvas", "canvas:html"):
        blk = normalize_block(
            dict(
                id=bid,
                kind="html_canvas",
                width="wide",
                content=joined,
                summary="HTML canvas block",
                props=dict(title="HTML 画板", isolated_theme=False),
            )
        )
        return blk, next_idx
    if lang == "mermaid":
        blk = normalize_block(
            dict(
                id=bid,
                kind="diagram",
                width="outset",
                content=joined,
                summary="Mermaid diagram",
                props=dict(format="mermaid"),
            )
        )
        return blk, next_idx
    return _make_text_block(
        kind="code", text=joined, bid=bid, props=dict(lang=lang)
    ), next_idx


def _consume_math(
    lines: list[str], start: int, bid: str | None
) -> tuple[dict, int]:
    body: list[str] = []
    idx = start + 1
    while idx < len(lines) and lines[idx].strip() != "$$":
        body.append(lines[idx])
        idx += 1
    next_idx = idx + 1 if idx < len(lines) else idx
    return (
        _make_text_block(kind="math", text="\n".join(body), bid=bid),
        next_idx,
    )


def _consume_paragraph(
    lines: list[str], start: int, bid: str | None
) -> tuple[dict, int]:
    buf = [lines[start]]
    idx = start + 1
    while idx < len(lines):
        stripped = lines[idx].strip()
        if (
            not stripped
            or ANCHOR_RE.match(stripped)
            or HEADING_RE.match(stripped)
            or FENCE_RE.match(stripped)
            or stripped in ("$$", "---", "***")
            or stripped.startswith(">")
            or LIST_RE.match(lines[idx])
        ):
            break
        buf.append(lines[idx])
        idx += 1
    return (
        _make_text_block(
            kind="paragraph", text="\n".join(buf).strip(), bid=bid
        ),
        idx,
    )


def _consume_prefix_group(
    lines: list[str], start: int, *, kind: str, bid: str | None
) -> tuple[dict, int]:
    buf: list[str] = []
    idx = start
    while idx < len(lines):
        line = lines[idx]
        if kind == "quote" and line.strip().startswith(">"):
            buf.append(line.strip().lstrip(">").lstrip())
            idx += 1
            continue
        if kind == "list" and LIST_RE.match(line):
            buf.append(line.rstrip())
            idx += 1
            continue
        break
    return _make_text_block(kind=kind, text="\n".join(buf), bid=bid), idx


def markdown_to_blocks(markdown: str) -> list[dict]:
    lines = markdown.replace("\r\n", "\n").split("\n")
    blocks: list[dict] = []
    idx = 0
    pending_id: str | None = None
    while idx < len(lines):
        stripped = lines[idx].strip()
        if not stripped:
            idx += 1
            continue
        anchor = ANCHOR_RE.match(stripped)
        if anchor:
            pending_id = anchor.group(1)
            idx += 1
            continue
        blk, idx = _parse_next_block(lines, idx, stripped, pending_id)
        pending_id = None
        blocks.append(blk)
    return normalize_blocks(blocks)


def _parse_next_block(
    lines: list[str], idx: int, stripped: str, bid: str | None
) -> tuple[dict, int]:
    heading = HEADING_RE.match(stripped)
    if heading:
        level = len(heading.group(1))
        return (
            _make_text_block(
                kind="heading",
                text=heading.group(2).strip(),
                bid=bid,
                props=dict(level=level),
            ),
            idx + 1,
        )
    if stripped in ("---", "***"):
        return _make_text_block(kind="divider", text="", bid=bid), idx + 1
    fence = FENCE_RE.match(stripped)
    if fence:
        return _consume_fenced(lines, idx, fence.group(1), bid)
    if stripped == "$$":
        return _consume_math(lines, idx, bid)
    if stripped.startswith(">"):
        return _consume_prefix_group(lines, idx, kind="quote", bid=bid)
    if LIST_RE.match(lines[idx]):
        return _consume_prefix_group(lines, idx, kind="list", bid=bid)
    return _consume_paragraph(lines, idx, bid)
