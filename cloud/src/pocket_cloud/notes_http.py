import re
from types import MappingProxyType
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse

from .app_releases import require_bearer_or_namespace
from .errors import RpcError
from .namespace import normalize_namespace
from .notes_assets import resolve_safe_asset_path, safe_download_mime
from .notes_dsl import AGENT_GUIDE_MARKDOWN
from .rpc import dispatch

MD_MIME = "text/markdown; charset=utf-8"
COMMENTS_SUFFIX = "/comments"
INVALID_REF = "INVALID_REF"
MAX_HTTP_BODY_BYTES = 1024 * 1024
REQ_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
ASSET_SECURITY_HEADERS = MappingProxyType(
    {
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
    }
)
VARY_ACCEPT = MappingProxyType({"Vary": "Accept"})


def _parse_q(params: list[str]) -> float:
    for item in params:
        if item.lower().startswith("q="):
            try:
                return max(0.0, min(1.0, float(item[2:])))
            except ValueError:
                return 0.0
    return 1.0


def _prefers_markdown(request: Request) -> bool:
    accept = request.headers.get("accept", "").strip()
    if not accept:
        return False
    md_q, json_q = 0.0, 0.0
    for raw_part in accept.split(","):
        segs = [s.strip() for s in raw_part.split(";") if s.strip()]
        if not segs:
            continue
        mime = segs[0].lower()
        qval = _parse_q(segs[1:])
        if mime in ("text/markdown", "text/plain"):
            md_q = max(md_q, qval)
        elif mime in ("application/json", "application/*"):
            json_q = max(json_q, qval)
    return md_q > 0.0 and md_q >= json_q


def _req_id(request: Request) -> str:
    hdr = request.headers.get("x-request-id", "").strip()
    if not hdr:
        return f"http_{uuid4().hex}"
    if not REQ_ID_RE.fullmatch(hdr):
        raise RpcError(400, "INVALID_REQUEST_ID", "Invalid X-Request-Id header")
    return hdr


def _ns(request: Request) -> str:
    return normalize_namespace(request.headers.get("x-pocket-namespace"))


def _auth(request: Request) -> str | None:
    return request.headers.get("authorization")


def _source(request: Request, params: dict | None = None) -> str:
    hdr = request.headers.get("x-pocket-author", "").strip()
    body_author = str((params or dict()).get("author") or "").strip()
    if hdr.startswith("@") or body_author.startswith("@"):
        return "agent"
    return "web"


def _attach_headers(request: Request, params: dict) -> dict:
    out = dict(params)
    author = request.headers.get("x-pocket-author", "").strip()
    if author and not str(out.get("author") or "").strip():
        out["author"] = author
    msg = request.headers.get("x-pocket-message", "").strip()
    if msg and not str(out.get("message") or "").strip():
        out["message"] = msg
    return out


async def _read_bounded_body(request: Request) -> bytes:
    raw = await request.body()
    if len(raw) > MAX_HTTP_BODY_BYTES:
        raise RpcError(
            413,
            "PAYLOAD_TOO_LARGE",
            f"Body exceeds {MAX_HTTP_BODY_BYTES} bytes",
        )
    return raw


async def _parse_json_dict(request: Request) -> dict:
    import json

    raw = await _read_bounded_body(request)
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise RpcError(400, "INVALID_JSON", "Invalid JSON body") from exc
    if not isinstance(parsed, dict):
        raise RpcError(422, "INVALID_PARAMS", "Body must be a JSON object")
    return parsed


async def _call_rpc(
    app: FastAPI,
    request: Request,
    method: str,
    params: dict,
    *,
    write: bool = False,
) -> dict:
    merged = _attach_headers(request, params)
    body: dict = dict(params=merged, source=_source(request, merged))
    if write:
        body["request_id"] = _req_id(request)
    res = await dispatch(
        app.state.ctx,
        method,
        body,
        authorization=_auth(request),
        namespace=_ns(request),
    )
    return res["data"]


async def _parse_append_body(request: Request) -> dict:
    ctype = (request.headers.get("content-type") or "").lower()
    if ctype.startswith("text/html"):
        raw = await _read_bounded_body(request)
        try:
            html = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise RpcError(400, "INVALID_ENCODING", "UTF-8 required") from exc
        title = request.headers.get("x-pocket-title", "").strip()
        summary = (
            request.headers.get("x-pocket-summary", "").strip() or "HTML canvas"
        )
        width = request.headers.get("x-pocket-width", "").strip() or "wide"
        out = dict(html=html, width=width, summary=summary)
        if title:
            out["title"] = title
        return out
    if ctype.startswith("text/markdown") or ctype.startswith("text/plain"):
        raw = await _read_bounded_body(request)
        try:
            md = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise RpcError(400, "INVALID_ENCODING", "UTF-8 required") from exc
        return dict(markdown=md)
    return await _parse_json_dict(request)


def _one_line(text: object) -> str:
    return " ".join(str(text or "").splitlines()).strip()


def _format_context_markdown(ctx_data: dict) -> str:
    lines = [f"# Pocket Context · {ctx_data['date']}", "", "## Events"]
    for ev in ctx_data.get("events", []):
        lines.append(
            f"- {ev.get('start_hhmm', '')}-{ev.get('end_hhmm', '')}"
            f" {_one_line(ev.get('title'))} (`{ev.get('event_id', '')}`)"
        )
    if not ctx_data.get("events"):
        lines.append("- (none)")
    lines.extend(["", "## Open Todos"])
    for td in ctx_data.get("todos", []):
        lines.append(
            f"- [{td.get('assignee', 'none')}] {_one_line(td.get('text'))}"
            f" (`{td.get('todo_id', '')}`)"
        )
    if not ctx_data.get("todos"):
        lines.append("- (none)")
    outline = ctx_data.get("record_outline", {})
    rec_id = outline.get("note_id") or ""
    head = outline.get("head_commit_id") or "empty"
    count = outline.get("block_count", 0)
    hdr = f"## Daily Record ({count} blocks"
    if rec_id:
        hdr += f", `{rec_id}` @ `{head}`"
    lines.extend(["", hdr + ")"])
    for blk in outline.get("blocks", []):
        lines.append(
            f"- `{blk['id']}` ({blk['kind']}): {_one_line(blk['preview'])}"
        )
    lines.extend(["", "## Open Comments"])
    for cmt in ctx_data.get("open_comments", []):
        lines.append(
            f"- `{cmt['comment_id']}` on `{cmt['note_id']}` "
            f"{cmt['author']}: {_one_line(cmt['body'])}"
        )
    return "\n".join(lines) + "\n"


def _register_agent_read_routes(app: FastAPI) -> None:
    @app.get("/v1/agent/guide")
    async def agent_guide():
        return PlainTextResponse(AGENT_GUIDE_MARKDOWN, media_type=MD_MIME)

    @app.get("/v1/agent/context/today")
    async def agent_context_today(request: Request, date: str = ""):
        params = dict(date=date) if date else dict()
        data = await _call_rpc(app, request, "context.today", params)
        if _prefers_markdown(request):
            return PlainTextResponse(
                _format_context_markdown(data),
                media_type=MD_MIME,
                headers=dict(VARY_ACCEPT),
            )
        return JSONResponse(dict(data=data), headers=dict(VARY_ACCEPT))

    @app.get("/v1/notes")
    async def http_list_notes(request: Request):
        qp = request.query_params
        params = {
            key: qp[key]
            for key in ("q", "kind", "tag", "collection", "limit")
            if qp.get(key)
        }
        data = await _call_rpc(app, request, "note.list", params)
        return JSONResponse(dict(data=data))


def _register_note_get_route(app: FastAPI) -> None:
    @app.get("/v1/notes/{ref:path}")
    async def http_get_note(ref: str, request: Request):
        clean_ref = ref.strip("/")
        if not clean_ref:
            raise RpcError(400, INVALID_REF, "Note ref is required")
        qp = request.query_params
        if clean_ref.endswith(COMMENTS_SUFFIX):
            note_ref = clean_ref.removesuffix(COMMENTS_SUFFIX).strip("/")
            if not note_ref:
                raise RpcError(400, INVALID_REF, "Note ref is required")
            params = dict(ref=note_ref)
            for key in ("status", "mention", "limit"):
                if qp.get(key):
                    params[key] = qp[key]
            data = await _call_rpc(app, request, "comment.list", params)
            return JSONResponse(dict(data=data))
        params = dict(ref=clean_ref, view=qp.get("view", "read"))
        if qp.get("block"):
            params["block_id"] = qp["block"]
        if qp.get("commit_id"):
            params["commit_id"] = qp["commit_id"]
        data = await _call_rpc(app, request, "note.get", params)
        if _prefers_markdown(request) and "markdown" in data:
            return PlainTextResponse(
                data["markdown"], media_type=MD_MIME, headers=dict(VARY_ACCEPT)
            )
        return JSONResponse(dict(data=data), headers=dict(VARY_ACCEPT))


def _register_note_post_route(app: FastAPI) -> None:
    @app.post("/v1/notes/{ref:path}")
    async def http_mutate_note(ref: str, request: Request):
        clean_ref = ref.strip("/")
        action_map = (
            ("/append", "note.append", True),
            ("/patch", "note.patch", False),
            ("/proposals", "proposal.create", False),
            (COMMENTS_SUFFIX, "comment.add", False),
        )
        for suffix, method, is_append in action_map:
            if clean_ref.endswith(suffix):
                note_ref = clean_ref.removesuffix(suffix).strip("/")
                if not note_ref:
                    raise RpcError(400, INVALID_REF, "Note ref is required")
                payload = (
                    await _parse_append_body(request)
                    if is_append
                    else await _parse_json_dict(request)
                )
                payload["ref"] = note_ref
                data = await _call_rpc(
                    app, request, method, payload, write=True
                )
                return JSONResponse(dict(data=data))
        raise RpcError(
            404,
            "ENDPOINT_NOT_FOUND",
            f"Unknown notes endpoint: /v1/notes/{clean_ref}",
            hint="Use /append, /patch, /proposals, or /comments.",
        )


def _register_note_doc_routes(app: FastAPI) -> None:
    _register_note_get_route(app)
    _register_note_post_route(app)


def _register_collab_asset_routes(app: FastAPI) -> None:
    @app.post("/v1/comments/{comment_id}/reply")
    async def http_reply_comment(comment_id: str, request: Request):
        payload = await _parse_json_dict(request)
        payload["comment_id"] = comment_id
        data = await _call_rpc(
            app, request, "comment.reply", payload, write=True
        )
        return JSONResponse(dict(data=data))

    @app.get("/v1/assets/{asset_id}")
    async def http_get_asset(asset_id: str, request: Request):
        ctx = app.state.ctx
        identity = await require_bearer_or_namespace(
            ctx, _auth(request), request.headers.get("x-pocket-namespace")
        )
        if "*" not in identity.scopes and "note.read" not in identity.scopes:
            raise RpcError(
                403, "FORBIDDEN", "Missing required scope: note.read"
            )
        ns = identity.namespace
        async with ctx.pool.connection() as conn:
            cursor = await conn.execute(
                """
                SELECT mime_type, filename, storage_path, sha256
                FROM note_assets
                WHERE namespace = %s AND asset_id = %s
                """,
                (ns, asset_id),
            )
            row = await cursor.fetchone()
        safe_path = (
            resolve_safe_asset_path(ctx, namespace=ns, storage_path=row[2])
            if row is not None
            else None
        )
        if safe_path is None:
            raise RpcError(404, "ASSET_NOT_FOUND", "Asset not found")
        headers = dict(ASSET_SECURITY_HEADERS)
        if row[3]:
            headers["ETag"] = f'"{row[3]}"'
        return FileResponse(
            path=safe_path,
            media_type=safe_download_mime(row[0]),
            filename=row[1] or asset_id,
            headers=headers,
        )


def register_notes_http_routes(app: FastAPI) -> None:
    _register_agent_read_routes(app)
    _register_note_doc_routes(app)
    _register_collab_asset_routes(app)
