from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse

from .errors import RpcError
from .namespace import normalize_namespace
from .notes_dsl import AGENT_GUIDE_MARKDOWN
from .rpc import dispatch

MD_MIME = "text/markdown; charset=utf-8"
COMMENTS_SUFFIX = "/comments"


def _prefers_markdown(request: Request) -> bool:
    accept = request.headers.get("accept", "")
    return "text/markdown" in accept or "text/plain" in accept


def _req_id(request: Request) -> str:
    hdr = request.headers.get("x-request-id", "").strip()
    return hdr or f"http_{uuid4().hex}"


def _ns(request: Request) -> str:
    return normalize_namespace(request.headers.get("x-pocket-namespace"))


def _auth(request: Request) -> str | None:
    return request.headers.get("authorization")


def _source(request: Request) -> str:
    if request.headers.get("x-pocket-author", "").strip().startswith("@"):
        return "agent"
    return "web"


def _attach_headers(request: Request, params: dict) -> dict:
    out = dict(params)
    author = request.headers.get("x-pocket-author", "").strip()
    if author and "author" not in out:
        out["author"] = author
    msg = request.headers.get("x-pocket-message", "").strip()
    if msg and "message" not in out:
        out["message"] = msg
    return out


async def _call_rpc(
    app: FastAPI,
    request: Request,
    method: str,
    params: dict,
    *,
    write: bool = False,
) -> dict:
    body: dict = dict(
        params=_attach_headers(request, params), source=_source(request)
    )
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
        raw = (await request.body()).decode("utf-8")
        return dict(html=raw, width="wide", summary="HTML canvas")
    if ctype.startswith("text/markdown") or ctype.startswith("text/plain"):
        raw = (await request.body()).decode("utf-8")
        return dict(markdown=raw)
    try:
        parsed = await request.json()
    except ValueError as exc:
        raise RpcError(400, "INVALID_JSON", "Invalid request body") from exc
    if not isinstance(parsed, dict):
        raise RpcError(422, "INVALID_PARAMS", "Body must be a JSON object")
    return parsed


def _format_context_markdown(ctx_data: dict) -> str:
    lines = [f"# Pocket Context · {ctx_data['date']}", "", "## Events"]
    for ev in ctx_data.get("events", []):
        lines.append(
            f"- {ev.get('start_hhmm', '')}-{ev.get('end_hhmm', '')}"
            f" {ev.get('title', '')} (`{ev.get('event_id', '')}`)"
        )
    if not ctx_data.get("events"):
        lines.append("- (none)")
    lines.extend(["", "## Open Todos"])
    for td in ctx_data.get("todos", []):
        lines.append(
            f"- [{td.get('assignee', 'none')}] {td.get('text', '')}"
            f" (`{td.get('todo_id', '')}`)"
        )
    if not ctx_data.get("todos"):
        lines.append("- (none)")
    outline = ctx_data.get("record_outline", {})
    count = outline.get("block_count", 0)
    lines.extend(["", f"## Daily Record ({count} blocks)"])
    for blk in outline.get("blocks", []):
        lines.append(f"- `{blk['id']}` ({blk['kind']}): {blk['preview']}")
    lines.extend(["", "## Open Comments"])
    for cmt in ctx_data.get("open_comments", []):
        lines.append(
            f"- `{cmt['comment_id']}` on `{cmt['note_id']}` "
            f"{cmt['author']}: {cmt['body']}"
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
                _format_context_markdown(data), media_type=MD_MIME
            )
        return JSONResponse(dict(data=data))

    @app.get("/v1/notes")
    async def http_list_notes(request: Request):
        qp = request.query_params
        params = {
            key: qp[key]
            for key in ("q", "kind", "tag", "collection")
            if qp.get(key)
        }
        data = await _call_rpc(app, request, "note.list", params)
        return JSONResponse(dict(data=data))


def _register_note_doc_routes(app: FastAPI) -> None:
    @app.get("/v1/notes/{ref:path}")
    async def http_get_note(ref: str, request: Request):
        qp = request.query_params
        if ref.endswith(COMMENTS_SUFFIX):
            note_ref = ref.removesuffix(COMMENTS_SUFFIX)
            params = dict(ref=note_ref)
            for key in ("status", "mention"):
                if qp.get(key):
                    params[key] = qp[key]
            data = await _call_rpc(app, request, "comment.list", params)
            return JSONResponse(dict(data=data))
        params = dict(ref=ref, view=qp.get("view", "read"))
        if qp.get("block"):
            params["block_id"] = qp["block"]
        data = await _call_rpc(app, request, "note.get", params)
        if _prefers_markdown(request) and "markdown" in data:
            return PlainTextResponse(data["markdown"], media_type=MD_MIME)
        return JSONResponse(dict(data=data))

    @app.post("/v1/notes/{ref:path}")
    async def http_mutate_note(ref: str, request: Request):
        action_map = (
            ("/append", "note.append", True),
            ("/patch", "note.patch", False),
            ("/proposals", "proposal.create", False),
            (COMMENTS_SUFFIX, "comment.add", False),
        )
        for suffix, method, is_append in action_map:
            if ref.endswith(suffix):
                payload = (
                    await _parse_append_body(request)
                    if is_append
                    else await request.json()
                )
                payload["ref"] = ref.removesuffix(suffix)
                data = await _call_rpc(
                    app, request, method, payload, write=True
                )
                return JSONResponse(dict(data=data))
        raise RpcError(
            404,
            "ENDPOINT_NOT_FOUND",
            f"Unknown notes endpoint: /v1/notes/{ref}",
            hint="Use /append, /patch, /proposals, or /comments.",
        )


def _register_collab_asset_routes(app: FastAPI) -> None:
    @app.post("/v1/comments/{comment_id}/reply")
    async def http_reply_comment(comment_id: str, request: Request):
        payload = await request.json()
        payload["comment_id"] = comment_id
        data = await _call_rpc(
            app, request, "comment.reply", payload, write=True
        )
        return JSONResponse(dict(data=data))

    @app.get("/v1/assets/{asset_id}")
    async def http_get_asset(asset_id: str, request: Request):
        ns = _ns(request)
        pool = app.state.ctx.pool
        async with pool.connection() as conn:
            cursor = await conn.execute(
                """
                SELECT mime_type, filename, storage_path FROM note_assets
                WHERE namespace = %s AND asset_id = %s
                """,
                (ns, asset_id),
            )
            row = await cursor.fetchone()
        if row is None or not Path(row[2]).is_file():
            raise RpcError(404, "ASSET_NOT_FOUND", "Asset not found")
        return FileResponse(
            path=row[2], media_type=row[0], filename=row[1] or asset_id
        )


def register_notes_http_routes(app: FastAPI) -> None:
    _register_agent_read_routes(app)
    _register_note_doc_routes(app)
    _register_collab_asset_routes(app)
