import json
from types import MappingProxyType
from uuid import uuid4

from .errors import RpcError

MAX_HTML_BYTES = 512 * 1024
MAX_DSL_NODES = 200
MAX_DSL_EDGES = 500
INVALID_DSL = "INVALID_DSL"
BOARD_PALETTE = MappingProxyType(
    {
        "default": ("var(--card)", "var(--ink)"),
        "accent": ("var(--vermilion-wash)", "var(--vermilion)"),
        "ok": ("var(--pine-wash)", "var(--pine)"),
        "muted": ("var(--subtle)", "var(--ink-2)"),
    }
)
NODE_WIDTH = 190
NODE_HEIGHT = 64
STEP_X = 260
STEP_Y = 128

AGENT_GUIDE_MARKDOWN = """# Pocket Cloud · Agent Quick Guide

Use `X-Pocket-Namespace: <namespace>` on every request (optional `Authorization: Bearer <token>`, `X-Pocket-Author: @your-agent`, `X-Pocket-Message: ...`, and `X-Request-Id: <id>` for idempotent retries).

## Zero-CLI HTTP Fallback Endpoints
- `GET /v1/agent/guide` — This guide (`text/markdown`).
- `GET /v1/agent/context/today` — Today's events, todos, Record outline, and open comments.
- `GET /v1/notes?q=...&kind=record|doc&tag=...&limit=50` — Search & list notes.
- `GET /v1/notes/{ref}?view=outline|read|raw&block=...&commit_id=...` — `{ref}` accepts `today`, `yesterday`, `YYYY-MM-DD`, `note_id`, or `slug`. Send `Accept: text/markdown` with `view=read` for raw Markdown.
- `POST /v1/notes/{ref}/append` — Accepts `Content-Type: text/markdown`, `text/html` (with optional `X-Pocket-Title`/`X-Pocket-Summary`/`X-Pocket-Width`), or JSON `{ markdown | html | whiteboard_dsl, title, width, summary, message }`.
- `POST /v1/notes/{ref}/patch` — Atomic block ops (`append`, `insert_after`, `replace`, `delete`, `move`) with optional `base_commit_id`.
- `POST /v1/notes/{ref}/proposals` — Submit a reviewable Proposal when `write_policy` is `review` or `locked`.
- `GET /v1/notes/{ref}/comments` & `POST /v1/notes/{ref}/comments` & `POST /v1/comments/{id}/reply`.
- `POST /v1/rpc/{method}` — Full RPC surface (`note.create`, `note.history`, `note.diff`, `note.revert`, `proposal.list`, etc.).

## Pocket Paper-Ink CSS Variables (Auto-injected into `html_canvas`)
Use these tokens so HTML canvases match the user's active reading theme (never use purple/indigo):
- `--paper` (page surface), `--card` (elevated card), `--subtle` (soft tint)
- `--ink` (primary text), `--ink-2` (secondary), `--ink-3` (muted)
- `--border`, `--rule`, `--vermilion` (accent), `--vermilion-wash`, `--pine` (ready/positive)
- `--sans`, `--serif`, `--mono`

## Best Practices
1. Read `view=outline` before `view=read`; only fetch `view=raw&block=...` when editing a canvas.
2. Always include a concise `summary` when posting `html_canvas` or `whiteboard` blocks.
3. Always provide `message` (commit summary) and `X-Pocket-Author` (`@agent`).
4. If you get `403 DOC_LOCKED`, retry against `/proposals` instead of overwriting.
"""


def validate_html_canvas(html: str) -> list[str]:
    if not isinstance(html, str) or not html.strip():
        raise RpcError(422, "INVALID_HTML", "HTML content must not be empty")
    raw_bytes = len(html.encode("utf-8"))
    if raw_bytes > MAX_HTML_BYTES:
        raise RpcError(
            422,
            "HTML_TOO_LARGE",
            f"HTML canvas exceeds {MAX_HTML_BYTES} bytes",
            hint="Trim embedded base64 assets or split into smaller blocks.",
        )
    warnings: list[str] = []
    lower = html.lower()
    if any(
        tok in lower
        for tok in (
            "parent.localstorage",
            "top.localstorage",
            "window.parent.localstorage",
        )
    ):
        warnings.append("Sandboxed iframe blocks access to parent storage")
    if "<meta" in lower and "http-equiv" in lower and "refresh" in lower:
        warnings.append("Meta refresh tags are discouraged inside canvases")
    return warnings


def _build_graph(
    nodes: list[dict], edges: list[dict]
) -> tuple[dict[str, list[str]], dict[str, int]]:
    incoming = {str(n["id"]): 0 for n in nodes}
    adj: dict[str, list[str]] = {str(n["id"]): [] for n in nodes}
    for edge in edges:
        src, dst = str(edge.get("from", "")), str(edge.get("to", ""))
        if src in adj and dst in incoming:
            adj[src].append(dst)
            incoming[dst] += 1
    return adj, incoming


def _bfs_component(
    start_ids: list[str],
    adj: dict[str, list[str]],
    levels: dict[str, int],
    max_level: int,
) -> None:
    queue = list(start_ids)
    for nid in start_ids:
        levels.setdefault(nid, 0)
    cursor = 0
    while cursor < len(queue):
        cur = queue[cursor]
        cursor += 1
        next_lvl = levels[cur] + 1
        if next_lvl > max_level:
            continue
        for nxt in adj.get(cur, []):
            if next_lvl > levels.get(nxt, -1):
                levels[nxt] = next_lvl
                queue.append(nxt)


def _compute_levels(
    nodes: list[dict], adj: dict[str, list[str]], incoming: dict[str, int]
) -> dict[str, int]:
    max_level = max(0, len(nodes) - 1)
    levels: dict[str, int] = dict()
    roots = [nid for nid, deg in incoming.items() if deg == 0]
    if roots:
        _bfs_component(roots, adj, levels, max_level)
    for node in nodes:
        nid = str(node["id"])
        if nid not in levels:
            _bfs_component([nid], adj, levels, max_level)
    return levels


def _assign_coords(
    buckets: dict[int, list[str]], direction: str
) -> dict[str, tuple[int, int]]:
    coords: dict[str, tuple[int, int]] = dict()
    for lvl, nids in sorted(buckets.items()):
        for rank, nid in enumerate(nids):
            coords[nid] = (
                (48 + rank * STEP_X, 48 + lvl * STEP_Y)
                if direction == "TD"
                else (48 + lvl * STEP_X, 48 + rank * STEP_Y)
            )
    return coords


def _compute_node_positions(
    nodes: list[dict], edges: list[dict], direction: str
) -> dict[str, tuple[int, int]]:
    adj, incoming = _build_graph(nodes, edges)
    levels = _compute_levels(nodes, adj, incoming)
    buckets: dict[int, list[str]] = dict()
    for node in nodes:
        nid = str(node["id"])
        buckets.setdefault(levels.get(nid, 0), []).append(nid)
    return _assign_coords(buckets, direction)


def _make_node_element(node: dict, x: int, y: int) -> dict:
    tone = str(node.get("tone", "default"))
    fill, stroke = BOARD_PALETTE.get(tone, BOARD_PALETTE["default"])
    shape = str(node.get("shape", "rectangle"))
    if shape not in ("rectangle", "diamond", "ellipse"):
        shape = "rectangle"
    label = str(node.get("label", node["id"]))
    width = max(NODE_WIDTH, min(320, 44 + len(label) * 11))
    return dict(
        id=str(node["id"]),
        type=shape,
        x=x,
        y=y,
        width=width,
        height=NODE_HEIGHT,
        label=label,
        backgroundColor=fill,
        strokeColor=stroke,
        strokeWidth=1.5,
        roundness=8,
    )


def _make_edge_element(
    edge: dict, coords: dict[str, tuple[int, int]], direction: str
) -> dict | None:
    src = str(edge.get("from", ""))
    dst = str(edge.get("to", ""))
    if src not in coords or dst not in coords:
        return None
    sx, sy = coords[src]
    dx, dy = coords[dst]
    if direction == "TD":
        p1 = (sx + NODE_WIDTH // 2, sy + NODE_HEIGHT)
        p2 = (dx + NODE_WIDTH // 2, dy)
    else:
        p1 = (sx + NODE_WIDTH, sy + NODE_HEIGHT // 2)
        p2 = (dx, dy + NODE_HEIGHT // 2)
    return dict(
        id=f"edge_{uuid4().hex[:8]}",
        type="arrow",
        fromId=src,
        toId=dst,
        x=p1[0],
        y=p1[1],
        points=[[0, 0], [p2[0] - p1[0], p2[1] - p1[1]]],
        label=str(edge.get("label", "")),
        strokeColor="var(--ink-2)",
        strokeWidth=1.5,
    )


def _validate_nodes(dsl: dict) -> tuple[list[dict], set[str]]:
    nodes = dsl.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        raise RpcError(422, INVALID_DSL, "whiteboard_dsl.nodes is required")
    if len(nodes) > MAX_DSL_NODES:
        raise RpcError(
            422, INVALID_DSL, f"whiteboard_dsl exceeds {MAX_DSL_NODES} nodes"
        )
    seen: set[str] = set()
    for node in nodes:
        if not isinstance(node, dict) or not str(node.get("id", "")).strip():
            raise RpcError(
                422, INVALID_DSL, "Each whiteboard node requires an id"
            )
        nid = str(node["id"]).strip()
        if nid in seen:
            raise RpcError(422, INVALID_DSL, f"Duplicate node id: {nid}")
        seen.add(nid)
    return nodes, seen


def _validate_dsl_inputs(dsl: dict) -> tuple[list[dict], list[dict], str]:
    if not isinstance(dsl, dict):
        raise RpcError(422, INVALID_DSL, "whiteboard_dsl must be an object")
    nodes, node_ids = _validate_nodes(dsl)
    edges = dsl.get("edges") or []
    if not isinstance(edges, list) or len(edges) > MAX_DSL_EDGES:
        raise RpcError(422, INVALID_DSL, "Invalid whiteboard_dsl.edges list")
    for edge in edges:
        if not isinstance(edge, dict):
            raise RpcError(422, INVALID_DSL, "Each edge must be an object")
        src = str(edge.get("from", "")).strip()
        dst = str(edge.get("to", "")).strip()
        if src not in node_ids or dst not in node_ids:
            raise RpcError(
                422, INVALID_DSL, f"Edge references unknown node: {src}->{dst}"
            )
    direction = str(dsl.get("direction", "LR")).upper()
    return nodes, edges, direction if direction in ("LR", "TD") else "LR"


def compile_whiteboard_dsl(dsl: dict) -> str:
    nodes, edges, direction = _validate_dsl_inputs(dsl)
    coords = _compute_node_positions(nodes, edges, direction)
    elements = [
        _make_node_element(node, *coords[str(node["id"])]) for node in nodes
    ]
    for edge in edges:
        built = _make_edge_element(edge, coords, direction)
        if built is not None:
            elements.append(built)
    scene = dict(
        type="pocket-whiteboard",
        version=1,
        title=str(dsl.get("title", "Whiteboard")),
        appState=dict(viewBackgroundColor="transparent"),
        elements=elements,
    )
    return json.dumps(scene, ensure_ascii=False)
