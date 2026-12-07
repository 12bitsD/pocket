from dataclasses import dataclass, replace
from hashlib import sha256
import json
from types import MappingProxyType

from psycopg.types.json import Jsonb

from .agents import list_agents, revoke_agent, set_agent
from .auth import authenticate_raw_conn, namespace_identity
from .bootstrap_svc import bootstrap_snapshot
from .calendar_svc import delete_event, list_events, set_event
from .errors import ERR_UNAUTHORIZED, RpcError
from .feishu_sync import (
    configure_feishu,
    create_feishu_auth_url,
    list_integrations,
    mirror_event_to_feishu,
    sync_feishu_rpc,
    unbind_feishu,
)
from .namespace import VALID_SOURCES
from .notes_routes import build_notes_routes
from .pairing import (
    PairingAttemptFailed,
    claim_pairing,
    create_pairing,
    register_failed_attempt,
)
from .todo_svc import delete_todo, list_todos, set_todo, toggle_todo
from .todo_trigger import trigger_todo
from .tokens import create_token, list_tokens, revoke_token
from .validators import require_text


def auth_status(ctx, conn, identity, params) -> dict:
    return dict(
        kind=identity.kind,
        label=identity.label,
        scopes=identity.scopes,
    )


@dataclass(frozen=True)
class RpcRoute:
    handler: object
    auth: str = "namespace"
    tx: str = "write"
    scope: str | None = None
    admin: bool = False


def _route(handler, **kwargs) -> RpcRoute:
    return RpcRoute(handler=handler, **kwargs)


# Single dispatch source: every RPC method declares its handler, auth
# level, transaction mode, optional scope, and admin flag here.
ROUTES = MappingProxyType(
    {
        "pairing.claim": _route(claim_pairing, auth="public"),
        "pairing.create": _route(create_pairing, auth="bearer", admin=True),
        "token.create": _route(create_token, auth="bearer", admin=True),
        "token.list": _route(list_tokens, auth="bearer", tx="read",
                             admin=True),
        "token.revoke": _route(revoke_token, auth="bearer", admin=True),
        "auth.status": _route(auth_status, tx="read"),
        "sync.bootstrap": _route(bootstrap_snapshot, tx="read"),
        "agent.list": _route(list_agents, tx="read", admin=True),
        "agent.set": _route(set_agent, admin=True),
        "agent.revoke": _route(revoke_agent, admin=True),
        "integration.list": _route(list_integrations, tx="read", admin=True),
        "integration.feishu.configure": _route(configure_feishu, admin=True),
        "integration.feishu.auth_url": _route(create_feishu_auth_url,
                                              admin=True),
        "integration.feishu.sync": _route(sync_feishu_rpc, tx="standalone",
                                          admin=True),
        "integration.feishu.unbind": _route(unbind_feishu, admin=True),
        "event.list": _route(list_events, tx="read", scope="event.read"),
        "event.set": _route(set_event, scope="event.write"),
        "event.delete": _route(delete_event, scope="event.write"),
        "todo.list": _route(list_todos, tx="read", scope="todo.read"),
        "todo.set": _route(set_todo, scope="todo.write"),
        "todo.toggle": _route(toggle_todo, scope="todo.write"),
        "todo.delete": _route(delete_todo, scope="todo.write"),
        "todo.trigger": _route(trigger_todo, tx="standalone",
                               scope="todo.write"),
        **build_notes_routes(_route),
    }
)


def parse_source(body: dict) -> str | None:
    source = body.get("source")
    if source is None:
        return None
    if not isinstance(source, str) or source not in VALID_SOURCES:
        raise RpcError(
            422, "INVALID_SOURCE", "source must be local, web, or agent"
        )
    return source


def check_permissions(route: RpcRoute, identity) -> None:
    if route.auth == "public":
        return
    if identity is None:
        raise RpcError(401, ERR_UNAUTHORIZED, "Valid bearer token required")
    if "*" in identity.scopes:
        return
    if route.admin:
        raise RpcError(403, "FORBIDDEN", "Personal token required")
    if route.scope is not None and route.scope not in identity.scopes:
        raise RpcError(
            403, "FORBIDDEN", "Missing required scope: %s" % route.scope
        )


def extract_bearer_token(
    route: RpcRoute, authorization: str | None
) -> str | None:
    if isinstance(authorization, str) and authorization.strip():
        if not authorization.startswith("Bearer "):
            # Never silently degrade a malformed credential to the
            # anonymous namespace identity.
            raise RpcError(401, ERR_UNAUTHORIZED, "Valid bearer token required")
        return authorization.removeprefix("Bearer ")
    if route.auth == "bearer":
        raise RpcError(401, ERR_UNAUTHORIZED, "Valid bearer token required")
    return None


def extract_params(body: dict) -> dict:
    params = body.get("params", dict())
    if not isinstance(params, dict):
        raise RpcError(422, "INVALID_PARAMS", "params must be an object")
    return params


@dataclass(frozen=True)
class RawRpcRequest:
    method: str
    body: dict
    source: str | None
    raw_token: str | None
    namespace: str


@dataclass(frozen=True)
class Call:
    ctx: object
    method: str
    identity: object
    params: dict


async def resolve_call(ctx, conn, req: RawRpcRequest) -> Call:
    raw_id = await authenticate_raw_conn(conn, req.raw_token)
    if raw_id is None and req.raw_token is not None:
        raise RpcError(401, ERR_UNAUTHORIZED, "Valid bearer token required")
    if raw_id is not None:
        identity = replace(
            raw_id,
            source=req.source or "local",
            namespace=req.namespace,
        )
    else:
        # Anonymous namespace identities must opt in to the advisory
        # local source; the safe default is web.
        identity = namespace_identity(req.namespace, req.source or "web")
    check_permissions(ROUTES[req.method], identity)
    return Call(ctx, req.method, identity, extract_params(req.body))


async def dispatch(ctx, method, body, *, authorization, namespace):
    route = ROUTES.get(method)
    if route is None:
        raise RpcError(404, "METHOD_NOT_FOUND", "Unknown RPC method")
    source = parse_source(body)
    raw_token = extract_bearer_token(route, authorization)
    req = RawRpcRequest(method, body, source, raw_token, namespace)
    if route.tx == "read":
        async with ctx.pool.connection() as conn:
            call = await resolve_call(ctx, conn, req)
            data = await call_handler(call, conn)
        return dict(data=data)
    if route.tx == "standalone":
        return await dispatch_standalone_write(ctx, req)
    try:
        return await dispatch_write(ctx, req)
    except PairingAttemptFailed as error:
        await register_failed_attempt(ctx.pool, error.code_id, ctx.clock())
        raise RpcError(
            401, "INVALID_PAIRING_CODE", "Pairing code is invalid"
        ) from error


async def call_handler(call: Call, conn):
    handler = ROUTES[call.method].handler
    result = handler(call.ctx, conn, call.identity, call.params)
    return await result if hasattr(result, "__await__") else result


def prepare_idempotency(call: Call, body: dict) -> tuple[str, str]:
    request_id = require_text(
        body.get("request_id"), "REQUEST_ID_REQUIRED", "request_id is required"
    )
    payload = dict(
        namespace=call.identity.namespace,
        token_id=call.identity.token_id,
        source=call.identity.source,
        params=call.params,
    )
    return request_id, hash_payload(payload)


async def store_idempotency(
    conn, call: Call, request_id: str, entry: dict
) -> None:
    await conn.execute(
        """
        INSERT INTO idempotency (
            namespace, method, request_id, payload_hash, response_body
        ) VALUES (%s, %s, %s, %s, %s)
        """,
        (
            call.identity.namespace,
            call.method,
            request_id,
            entry["hash"],
            Jsonb(entry["response"]),
        ),
    )


async def dispatch_write(ctx, req: RawRpcRequest) -> dict:
    call = None
    response = None
    async with ctx.write_tx() as tx:
        call = await resolve_call(ctx, tx, req)
        request_id, payload_hash = prepare_idempotency(call, req.body)
        cached = await replay_response(
            tx,
            namespace=call.identity.namespace,
            method=call.method,
            request_id=request_id,
            payload_hash=payload_hash,
        )
        if cached is not None:
            response = cached
        else:
            data = await call_handler(call, tx)
            response = dict(data=data)
            entry = dict(hash=payload_hash, response=response)
            await store_idempotency(tx, call, request_id, entry)
    if call is not None and call.method == "token.revoke":
        await ctx.hub.kick_token(response["data"]["token_id"])
    if call is not None and call.method in ("event.set", "event.delete"):
        ev_id = response["data"].get("event_id")
        if ev_id:
            await mirror_event_to_feishu(
                ctx,
                namespace=call.identity.namespace,
                event_id=ev_id,
                deleted=call.method == "event.delete",
            )
    return response


def standalone_lock_key(body: dict) -> str | None:
    raw = body.get("request_id")
    if not isinstance(raw, str) or not raw.strip():
        return None
    return sha256(raw.strip().encode()).hexdigest()


async def run_standalone_write_locked(ctx, req: RawRpcRequest) -> dict:
    call = None
    request_id = ""
    payload_hash = ""
    async with ctx.write_tx() as tx:
        call = await resolve_call(ctx, tx, req)
        request_id, payload_hash = prepare_idempotency(call, req.body)
        cached = await replay_response(
            tx,
            namespace=call.identity.namespace,
            method=call.method,
            request_id=request_id,
            payload_hash=payload_hash,
        )
        if cached is not None:
            return cached
    handler = ROUTES[call.method].handler
    data = await handler(ctx, call.identity, call.params)
    response = dict(data=data)
    entry = dict(hash=payload_hash, response=response)
    async with ctx.write_tx() as tx:
        await store_idempotency(tx, call, request_id, entry)
    return response


async def dispatch_standalone_write(ctx, req: RawRpcRequest) -> dict:
    key = standalone_lock_key(req.body)
    if key is None:
        return await run_standalone_write_locked(ctx, req)
    async with ctx.standalone_lock(
        req.method, namespace=req.namespace, request_id=key
    ):
        return await run_standalone_write_locked(ctx, req)


async def replay_response(
    conn, *, namespace: str, method: str, request_id: str, payload_hash: str
):
    cursor = await conn.execute(
        """
        SELECT payload_hash, response_body FROM idempotency
        WHERE namespace = %s AND method = %s AND request_id = %s
        """,
        (namespace, method, request_id),
    )
    row = await cursor.fetchone()
    if row is None:
        return None
    if row[0] != payload_hash:
        raise RpcError(409, "REQUEST_ID_CONFLICT", "request_id payload changed")
    return row[1]


def hash_payload(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return sha256(canonical.encode()).hexdigest()
