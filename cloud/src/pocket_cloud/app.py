import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
import httpx

from .app_releases import (
    APK_MIME,
    APK_SUFFIX,
    CLI_MIME,
    apk_prefix,
    require_bearer_auth,
    require_bearer_or_namespace,
    resolve_latest_cli,
    resolve_local_apk,
    scan_local_latest,
    store_uploaded_apk,
    store_uploaded_cli,
)
from .auth import sync_bootstrap
from .config import Settings
from .context import AppContext
from .db import open_pool, run_migrations
from .deliveries import record_delivery_result
from .errors import RpcError
from .feishu_sync import complete_feishu_callback
from .namespace import normalize_namespace
from .notes_http import register_notes_http_routes
from .notes_web import register_notes_web
from .rpc import dispatch
from .scheduler import scheduler_loop
from .sync_log import WS_CLOSE_INVALID_REQUEST
from .sync_ws import handle_sync_ws


async def parse_json_object(request: Request) -> dict:
    try:
        body = await request.json()
    except ValueError as exc:
        raise RpcError(
            400, "INVALID_JSON", "Request body must be JSON"
        ) from exc
    if not isinstance(body, dict):
        raise RpcError(422, "INVALID_PARAMS", "Request body must be an object")
    return body


def build_lifespan(settings: Settings):
    @asynccontextmanager
    async def lifespan(app):
        pool = await open_pool(settings.database_url)
        http_client = httpx.AsyncClient(follow_redirects=False, timeout=10.0)
        stop_event = asyncio.Event()
        scheduler_task = None
        try:
            await run_migrations(pool)
            await sync_bootstrap(pool, settings.bootstrap_key)
            ctx = AppContext(
                settings=settings, pool=pool, http_client=http_client
            )
            app.state.ctx = ctx
            if settings.scheduler_enabled:
                scheduler_task = asyncio.create_task(
                    scheduler_loop(ctx, stop_event)
                )
            yield
        finally:
            stop_event.set()
            if scheduler_task is not None:
                scheduler_task.cancel()
                await asyncio.gather(scheduler_task, return_exceptions=True)
            await http_client.aclose()
            await pool.close()

    return lifespan


def register_app_release_routes(app: FastAPI) -> None:
    @app.get("/v1/app/latest")
    async def app_latest(request: Request, app_name: str = "calendar"):
        ctx = app.state.ctx
        await require_bearer_or_namespace(
            ctx,
            request.headers.get("authorization"),
            request.headers.get("x-pocket-namespace"),
        )
        target = request.query_params.get("app") or app_name
        return dict(data=scan_local_latest(ctx.settings.releases_dir, target))

    @app.get("/v1/app/download/{version}")
    async def app_download(version: str, request: Request):
        ctx = app.state.ctx
        await require_bearer_or_namespace(
            ctx,
            request.headers.get("authorization"),
            request.headers.get("x-pocket-namespace"),
        )
        target = request.query_params.get("app") or "calendar"
        apk_path, hex_hash = resolve_local_apk(
            ctx.settings.releases_dir, raw_ver=version, app=target
        )
        return FileResponse(
            path=apk_path,
            media_type=APK_MIME,
            filename=f"{apk_prefix(target)}{version}{APK_SUFFIX}",
            headers={"X-Pocket-Sha256": hex_hash},
        )

    @app.post("/v1/app/releases")
    async def app_upload(request: Request, version: str, notes: str = ""):
        ctx = app.state.ctx
        await require_bearer_auth(
            ctx, request.headers.get("authorization"), require_admin=True
        )
        target = request.query_params.get("app") or "calendar"
        meta = store_uploaded_apk(
            ctx.settings.releases_dir,
            raw_ver=version,
            raw_bytes=await request.body(),
            notes=notes,
            app=target,
        )
        event = (
            "APP_UPDATE" if meta["app"] == "calendar" else "NOTES_APP_UPDATE"
        )
        ctx.hub.publish_many([dict(type=event, app=meta["app"], release=meta)])
        return dict(data=meta)


def register_cli_release_routes(app: FastAPI) -> None:
    @app.post("/v1/cli/releases")
    async def cli_upload(request: Request, version: str):
        ctx = app.state.ctx
        await require_bearer_auth(
            ctx, request.headers.get("authorization"), require_admin=True
        )
        meta = store_uploaded_cli(
            ctx.settings.releases_dir,
            raw_ver=version,
            raw_bytes=await request.body(),
        )
        return dict(data=meta)

    @app.get("/v1/cli/pocket.pyz")
    async def cli_download(request: Request):
        ctx = app.state.ctx
        await require_bearer_or_namespace(
            ctx,
            request.headers.get("authorization"),
            request.headers.get("x-pocket-namespace"),
        )
        cli_path, ver, hex_hash = resolve_latest_cli(ctx.settings.releases_dir)
        return FileResponse(
            path=cli_path,
            media_type=CLI_MIME,
            filename="pocket.pyz",
            headers={"X-Pocket-Sha256": hex_hash, "X-Pocket-Version": ver},
        )


def register_feishu_routes(app: FastAPI) -> None:
    @app.get("/v1/integrations/feishu/callback")
    async def feishu_callback(code: str = "", state: str = ""):
        style = (
            "font-family:sans-serif;padding:32px;"
            "background:#f6f2e9;color:#1a1917"
        )
        if not code or not state:
            return HTMLResponse(
                f"<!doctype html><meta charset=utf-8><body style='{style}'>"
                "<h2>飞书授权参数不完整</h2></body>",
                status_code=400,
            )
        stats = await complete_feishu_callback(
            app.state.ctx, code=code, state=state
        )
        msg = (
            f"导入 {stats['imported']} · 更新 {stats['updated']} "
            f"· 删除 {stats['deleted']}"
        )
        return HTMLResponse(
            f"<!doctype html><meta charset=utf-8><body style='{style}'>"
            f"<h2>已绑定飞书日历</h2><p>{msg}</p>"
            "<p>现在可以切回 Pocket Calendar。</p></body>"
        )


async def _resolve_ws_namespace(websocket: WebSocket) -> str | None:
    try:
        return normalize_namespace(websocket.query_params.get("namespace"))
    except RpcError:
        await websocket.accept()
        await websocket.close(
            code=WS_CLOSE_INVALID_REQUEST, reason="Invalid namespace"
        )
        return None


def register_core_routes(app: FastAPI) -> None:
    @app.exception_handler(RpcError)
    async def rpc_error_handler(request, error):
        err = dict(code=error.code, message=error.message)
        if error.hint:
            err["hint"] = error.hint
        return JSONResponse(dict(error=err), status_code=error.status)

    @app.get("/healthz")
    async def health():
        return dict(status="ok")


def register_data_routes(app: FastAPI) -> None:
    @app.post("/v1/rpc/{method}")
    async def rpc(method: str, request: Request):
        body = await parse_json_object(request)
        namespace = normalize_namespace(
            request.headers.get("x-pocket-namespace")
        )
        return await dispatch(
            app.state.ctx,
            method,
            body,
            authorization=request.headers.get("authorization"),
            namespace=namespace,
        )

    @app.post("/v1/deliveries/{delivery_id}/result")
    async def delivery_result(delivery_id: str, request: Request):
        body = await parse_json_object(request)
        return await record_delivery_result(
            app.state.ctx,
            delivery_id,
            body,
            request.headers.get("authorization"),
        )

    @app.websocket("/v1/link")
    async def sync_link(websocket: WebSocket):
        namespace = await _resolve_ws_namespace(websocket)
        if namespace is not None:
            await handle_sync_ws(app.state.ctx, websocket, namespace)


def create_app(settings: Settings) -> FastAPI:
    app = FastAPI(title="Pocket Cloud", lifespan=build_lifespan(settings))
    app.state.settings = settings
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Pocket-Namespace",
            "X-Pocket-Author",
            "X-Pocket-Message",
            "X-Request-Id",
        ],
    )
    register_core_routes(app)
    register_app_release_routes(app)
    register_cli_release_routes(app)
    register_feishu_routes(app)
    register_data_routes(app)
    register_notes_http_routes(app)
    register_notes_web(app, settings.notes_web_dir)
    return app
