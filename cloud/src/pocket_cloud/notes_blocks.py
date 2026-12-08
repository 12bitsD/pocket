from hashlib import sha256
import json
import re
from types import MappingProxyType
from uuid import uuid4

from .errors import RpcError
from .notes_dsl import validate_html_canvas

BLOCK_KINDS = frozenset(
    {
        "heading", "paragraph", "quote", "callout", "list", "code", "math",
        "table", "divider", "entry_stamp", "media", "pocket_ref",
        "html_canvas", "diagram", "whiteboard", "events",
    }
)
BLOCK_WIDTHS = frozenset({"body", "outset", "wide"})
BLOB_BLOCK_KINDS = frozenset({"html_canvas", "whiteboard", "diagram"})
WRITE_POLICIES = frozenset({"direct", "review", "locked"})
NOTE_KINDS = frozenset({"record", "doc"})
ACL_SCOPES = frozenset({"all", "collection", "tag", "note"})
ACL_PERMS = frozenset({"read", "append", "propose", "write"})
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*(?:/[a-z0-9][a-z0-9_-]*)*$")
BLOCK_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
MAX_BLOB_CONTENT_BYTES = 512 * 1024
MAX_TEXT_BYTES = 128 * 1024
MAX_PROPS_BYTES = 256 * 1024
MAX_BLOCKS_PER_NOTE = 2000
INVALID_BLOCK = "INVALID_BLOCK"
INVALID_REF = "INVALID_REF"
BLOCK_TOO_LARGE = "BLOCK_TOO_LARGE"
ANCHOR_RE = re.compile(r"^<!--\s*blk:([a-zA-Z0-9_-]{1,64})\s*-->$")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
FENCE_RE = re.compile(r"^(`{3,}|~{3,})([a-zA-Z0-9_:.-]*)(?:\s.*)?$")
LIST_RE = re.compile(r"^(\s*[-*+]|\s*\d+\.)\s+")


def safe_heading_level(props: dict | None) -> int:
    try:
        return max(1, min(6, int((props or dict()).get("level", 1))))
    except (TypeError, ValueError):
        return 1
CALLOUT_RE = re.compile(r"^\[!([a-zA-Z]+)\]\s*(.*)$")

BLOB_KIND_MAP = MappingProxyType(
    {"html_canvas": "html", "whiteboard": "whiteboard", "diagram": "diagram"}
)
_HTML_SPEC = (
    "html_canvas", "wide", "HTML canvas block",
    {"title": "HTML 画板", "isolated_theme": False},
)
_DIAGRAM_SPEC = ("diagram", "outset", "Mermaid diagram", {"format": "mermaid"})
_BOARD_SPEC = ("whiteboard", "wide", "Whiteboard", {"title": "自由白板"})
FENCE_SPECS = MappingProxyType(
    {
        "html:canvas": _HTML_SPEC, "canvas:html": _HTML_SPEC,
        "mermaid": _DIAGRAM_SPEC, "diagram": _DIAGRAM_SPEC,
        "whiteboard": _BOARD_SPEC,
    }
)


def new_block_id() -> str:
    return f"blk_{uuid4().hex[:8]}"


def content_hash(raw: str) -> str:
    return "sha256:" + sha256(raw.encode("utf-8")).hexdigest()


def _parse_block_id(raw_id) -> str:
    if not isinstance(raw_id, str) or not raw_id.strip():
        return new_block_id()
    bid = raw_id.strip()
    if not BLOCK_ID_RE.fullmatch(bid):
        raise RpcError(422, INVALID_BLOCK, f"Invalid block id: {bid}")
    return bid


def _parse_block_content(kind: str, raw_content) -> str:
    content = str(raw_content)
    if kind == "html_canvas":
        if content.strip():
            validate_html_canvas(content)
        return content
    if len(content.encode("utf-8")) > MAX_BLOB_CONTENT_BYTES:
        raise RpcError(
            422, BLOCK_TOO_LARGE, f"{kind} content exceeds 512KB limit"
        )
    return content


def _check_block_sizes(text: str, props: dict) -> None:
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        raise RpcError(422, BLOCK_TOO_LARGE, "block.text exceeds 128KB limit")
    props_size = len(json.dumps(props, ensure_ascii=False).encode("utf-8"))
    if props_size > MAX_PROPS_BYTES:
        raise RpcError(422, BLOCK_TOO_LARGE, "block.props exceeds 256KB limit")


def normalize_block(raw: dict) -> dict:
    if not isinstance(raw, dict):
        raise RpcError(422, INVALID_BLOCK, "Each block must be an object")
    kind = raw.get("kind")
    if kind not in BLOCK_KINDS:
        raise RpcError(422, INVALID_BLOCK, f"Unknown block kind: {kind}")
    width = raw.get("width", "body")
    if width not in BLOCK_WIDTHS:
        raise RpcError(422, INVALID_BLOCK, f"Invalid block width: {width}")
    props = dict() if raw.get("props") is None else raw.get("props")
    if not isinstance(props, dict):
        raise RpcError(422, INVALID_BLOCK, "block.props must be an object")
    text = "" if raw.get("text") is None else str(raw.get("text"))
    _check_block_sizes(text, props)
    block = dict(
        id=_parse_block_id(raw.get("id")),
        kind=kind,
        width=width,
        text=text,
        caption="" if raw.get("caption") is None else str(raw.get("caption")),
        summary="" if raw.get("summary") is None else str(raw.get("summary")),
        props=dict(props),
    )
    if raw.get("content") is not None:
        block["content"] = _parse_block_content(kind, raw["content"])
    return block


def normalize_blocks(raw_blocks: list) -> list[dict]:
    if not isinstance(raw_blocks, list):
        raise RpcError(422, "INVALID_BLOCKS", "blocks must be a list")
    if len(raw_blocks) > MAX_BLOCKS_PER_NOTE:
        raise RpcError(
            422,
            "TOO_MANY_BLOCKS",
            f"Document exceeds {MAX_BLOCKS_PER_NOTE} blocks limit",
        )
    seen: set[str] = set()
    result: list[dict] = []
    for item in raw_blocks:
        blk = normalize_block(item)
        while blk["id"] in seen:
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


def _build_fenced_block(*, lang: str, joined: str, bid: str | None) -> dict:
    spec = FENCE_SPECS.get(lang.lower())
    if spec is not None:
        return normalize_block(
            dict(
                id=bid,
                kind=spec[0],
                width=spec[1],
                content=joined,
                summary=spec[2],
                props=dict(spec[3]),
            )
        )
    return _make_text_block(
        kind="code", text=joined, bid=bid, props=dict(lang=lang)
    )


def _consume_fenced(
    lines: list[str], start: int, fence_match, bid: str | None
) -> tuple[dict, int]:
    marker_ch = fence_match.group(1)[0]
    min_len = len(fence_match.group(1))
    body: list[str] = []
    idx = start + 1
    closed = False
    while idx < len(lines):
        s = lines[idx].strip()
        if len(s) >= min_len and set(s) == {marker_ch}:
            closed = True
            idx += 1
            break
        body.append(lines[idx])
        idx += 1
    if not closed:
        return _consume_paragraph(lines, start, bid)
    blk = _build_fenced_block(
        lang=fence_match.group(2), joined="\n".join(body), bid=bid
    )
    return blk, idx


def _consume_math(
    lines: list[str], start: int, bid: str | None
) -> tuple[dict, int]:
    body: list[str] = []
    idx = start + 1
    closed = False
    while idx < len(lines):
        if lines[idx].strip() == "$$":
            closed = True
            idx += 1
            break
        body.append(lines[idx])
        idx += 1
    if not closed:
        return _consume_paragraph(lines, start, bid)
    return _make_text_block(kind="math", text="\n".join(body), bid=bid), idx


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
    blk = _make_text_block(
        kind="paragraph", text="\n".join(buf).strip(), bid=bid
    )
    return blk, idx


def _strip_quote_prefix(line: str) -> str:
    s = line.lstrip()
    if s.startswith(">"):
        s = s[1:]
        if s.startswith(" "):
            s = s[1:]
    return s.rstrip()


def _consume_prefix_group(
    lines: list[str], start: int, *, kind: str, bid: str | None
) -> tuple[dict, int]:
    buf: list[str] = []
    idx = start
    while idx < len(lines):
        line = lines[idx]
        if kind == "quote" and line.strip().startswith(">"):
            buf.append(_strip_quote_prefix(line))
            idx += 1
        elif kind == "list" and LIST_RE.match(line):
            buf.append(line.rstrip())
            idx += 1
        else:
            break
    if kind == "quote" and buf:
        callout = CALLOUT_RE.match(buf[0])
        if callout:
            rest = [callout.group(2), *buf[1:]]
            text = "\n".join(p for p in rest if p or len(rest) > 1).strip()
            return (
                _make_text_block(
                    kind="callout",
                    text=text,
                    bid=bid,
                    props=dict(tone=callout.group(1).lower()),
                ),
                idx,
            )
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


def _match_single_line_block(stripped: str, bid: str | None) -> dict | None:
    heading = HEADING_RE.match(stripped)
    if heading:
        return _make_text_block(
            kind="heading",
            text=heading.group(2).strip(),
            bid=bid,
            props=dict(level=len(heading.group(1))),
        )
    if stripped in ("---", "***"):
        return _make_text_block(kind="divider", text="", bid=bid)
    if stripped.startswith("$$") and stripped.endswith("$$"):
        inner = stripped[2:-2].strip()
        if len(stripped) > 4 and inner:
            return _make_text_block(kind="math", text=inner, bid=bid)
    return None


def _parse_next_block(
    lines: list[str], idx: int, stripped: str, bid: str | None
) -> tuple[dict, int]:
    single = _match_single_line_block(stripped, bid)
    if single is not None:
        return single, idx + 1
    fence = FENCE_RE.match(stripped)
    if fence:
        return _consume_fenced(lines, idx, fence, bid)
    if stripped == "$$":
        return _consume_math(lines, idx, bid)
    if stripped.startswith(">"):
        return _consume_prefix_group(lines, idx, kind="quote", bid=bid)
    if LIST_RE.match(lines[idx]):
        return _consume_prefix_group(lines, idx, kind="list", bid=bid)
    return _consume_paragraph(lines, idx, bid)
