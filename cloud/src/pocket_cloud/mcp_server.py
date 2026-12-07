"""Stdlib JSON-RPC 2.0 stdio MCP server wrapping Pocket Cloud RPC."""

import asyncio
from contextlib import redirect_stdout
import inspect
import json
import sys
from types import MappingProxyType
from uuid import uuid4

from .errors import CliError, RpcError
from .mcp_tools import TOOL_ROUTE_MAP, TOOL_SPECS, list_mcp_tools

__all__ = [
    "TOOL_ROUTE_MAP",
    "TOOL_SPECS",
    "handle_mcp_request",
    "list_mcp_tools",
    "run_stdio_mcp",
]

JSONRPC_VERSION = "2.0"
PROTOCOL_VERSION = "2024-11-05"
SUPPORTED_PROTOCOLS = ("2025-03-26", "2024-11-05")
SERVER_INFO = MappingProxyType({"name": "pocket-mcp", "version": "0.2.0"})


def _rpc_error(req_id, code: int, message: str) -> dict:
    return dict(
        jsonrpc=JSONRPC_VERSION,
        id=req_id,
        error=dict(code=code, message=message),
    )


def _rpc_ok(req_id, result: dict) -> dict:
    return dict(jsonrpc=JSONRPC_VERSION, id=req_id, result=result)


def _negotiate_protocol(params) -> str:
    if isinstance(params, dict):
        requested = params.get("protocolVersion")
        if requested in SUPPORTED_PROTOCOLS:
            return str(requested)
    return PROTOCOL_VERSION


def _validate_request(req) -> tuple[object, str, dict | None]:
    if not isinstance(req, dict):
        return None, "", _rpc_error(None, -32600, "Invalid Request: object")
    if req.get("jsonrpc") != JSONRPC_VERSION:
        err = _rpc_error(req.get("id"), -32600, "jsonrpc must be '2.0'")
        return req.get("id"), "", err
    req_id = req.get("id")
    method = req.get("method")
    if not isinstance(method, str) or not method:
        return req_id, "", _rpc_error(req_id, -32600, "method is required")
    return req_id, method, None


async def _dispatch_tools_call(
    rpc, req_id, raw_params, *, default_author: str
) -> dict:
    params = dict() if raw_params is None else raw_params
    if not isinstance(params, dict):
        return _rpc_error(req_id, -32602, "params must be an object")
    return await _handle_tool_call(
        rpc, req_id, params, default_author=default_author
    )


async def handle_mcp_request(
    rpc, req, *, default_author: str = "@mcp-agent"
) -> dict | None:
    if (
        isinstance(req, dict)
        and "id" not in req
        and req.get("jsonrpc") == JSONRPC_VERSION
    ):
        return None
    req_id, method, err = _validate_request(req)
    if err is not None:
        return err
    if method == "ping":
        return _rpc_ok(req_id, dict())
    if method == "initialize":
        return _rpc_ok(
            req_id,
            dict(
                protocolVersion=_negotiate_protocol(req.get("params")),
                capabilities=dict(tools=dict()),
                serverInfo=dict(SERVER_INFO),
            ),
        )
    if method == "tools/list":
        return _rpc_ok(req_id, dict(tools=list_mcp_tools()))
    if method == "tools/call":
        return await _dispatch_tools_call(
            rpc, req_id, req.get("params"), default_author=default_author
        )
    return _rpc_error(req_id, -32601, f"Unknown MCP method: {method}")


def _format_tool_error(exc: Exception) -> str:
    if isinstance(exc, RpcError):
        detail = f"{exc.code}: {exc.message}"
        return f"{detail}\nHint: {exc.hint}" if exc.hint else detail
    return str(exc) or exc.__class__.__name__


def _accepts_source_kwarg(fn) -> bool:
    params = inspect.signature(fn).parameters
    if "source" in params:
        return True
    return any(
        p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()
    )


async def _invoke_rpc(rpc, method: str, arguments: dict, req_id: str | None):
    if _accepts_source_kwarg(rpc.call):
        return await rpc.call(method, arguments, req_id, source="agent")
    return await rpc.call(method, arguments, req_id)


def _prepare_tool_args(
    raw_args, *, is_write: bool, default_author: str
) -> tuple[dict, str | None]:
    arguments = dict(raw_args)
    custom_id = str(arguments.pop("request_id", "") or "").strip()
    if not is_write:
        return arguments, None
    raw_author = str(arguments.get("author") or "").strip()
    if not raw_author.startswith("@"):
        arguments["author"] = default_author
    return arguments, custom_id or f"mcp_{uuid4().hex}"


async def _handle_tool_call(
    rpc, req_id, params: dict, *, default_author: str
) -> dict:
    name = str(params.get("name", ""))
    route = TOOL_ROUTE_MAP.get(name)
    if route is None:
        return _rpc_error(req_id, -32602, f"Unknown tool: {name}")
    raw_args = params.get("arguments")
    args_dict = dict() if raw_args is None else raw_args
    if not isinstance(args_dict, dict):
        return _rpc_error(req_id, -32602, "arguments must be an object")
    arguments, rpc_req_id = _prepare_tool_args(
        args_dict, is_write=route[1], default_author=default_author
    )
    try:
        data = await _invoke_rpc(rpc, route[0], arguments, rpc_req_id)
        is_read_view = arguments.get("view", "read") == "read"
        if name == "pocket_note_read" and is_read_view:
            data = {k: v for k, v in data.items() if k != "blocks"}
        rendered = json.dumps(data, ensure_ascii=False, indent=2)
        result = dict(
            content=[dict(type="text", text=rendered)], isError=False
        )
    except (CliError, RpcError, OSError, ValueError) as exc:
        result = dict(
            content=[dict(type="text", text=_format_tool_error(exc))],
            isError=True,
        )
    return _rpc_ok(req_id, result)


async def _dispatch_stdio_line(rpc, *, raw: str, default_author: str):
    try:
        req = json.loads(raw)
    except ValueError:
        return _rpc_error(None, -32700, "Parse error: invalid JSON")
    try:
        return await handle_mcp_request(
            rpc, req, default_author=default_author
        )
    except (
        CliError,
        RpcError,
        OSError,
        ValueError,
        TypeError,
        KeyError,
    ) as exc:
        err_id = req.get("id") if isinstance(req, dict) else None
        return _rpc_error(err_id, -32603, f"Internal error: {exc}")


async def run_stdio_mcp(rpc, *, default_author: str = "@mcp-agent") -> dict:
    loop = asyncio.get_running_loop()
    protocol_out = sys.stdout
    with redirect_stdout(sys.stderr):
        while True:
            line = await loop.run_in_executor(None, sys.stdin.readline)
            if not line:
                break
            raw = line.strip()
            if not raw:
                continue
            resp = await _dispatch_stdio_line(
                rpc, raw=raw, default_author=default_author
            )
            if resp is not None:
                protocol_out.write(
                    json.dumps(resp, ensure_ascii=False) + "\n"
                )
                protocol_out.flush()
    return dict(stopped=True)
