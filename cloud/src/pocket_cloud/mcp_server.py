"""Stdlib JSON-RPC 2.0 stdio MCP server wrapping Pocket Cloud RPC."""

import asyncio
import json
import sys
from types import MappingProxyType
from uuid import uuid4

from .errors import CliError, RpcError

JSONRPC_VERSION = "2.0"
PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = MappingProxyType({"name": "pocket-mcp", "version": "0.1.0"})

TOOL_SPECS = (
    (
        "pocket_context_today",
        "context.today",
        False,
        "Get today's events, open todos, daily record outline, and comments.",
        {"type": "object", "properties": {"date": {"type": "string"}}},
    ),
    (
        "pocket_note_search",
        "note.list",
        False,
        "Search Pocket Notes by query, kind (record|doc), tag, or collection.",
        {
            "type": "object",
            "properties": {
                "q": {"type": "string"},
                "kind": {"type": "string"},
                "tag": {"type": "string"},
                "collection": {"type": "string"},
            },
        },
    ),
    (
        "pocket_note_read",
        "note.get",
        False,
        "Read a note progressively: view=outline|read|raw, ref=today|id|slug.",
        {
            "type": "object",
            "required": ["ref"],
            "properties": {
                "ref": {"type": "string"},
                "view": {"type": "string", "default": "read"},
                "block_id": {"type": "string"},
            },
        },
    ),
    (
        "pocket_note_append",
        "note.append",
        True,
        "Append Markdown, HTML canvas, or whiteboard DSL to a note or today.",
        {
            "type": "object",
            "required": ["ref"],
            "properties": {
                "ref": {"type": "string"},
                "markdown": {"type": "string"},
                "html": {"type": "string"},
                "whiteboard_dsl": {"type": "object"},
                "section": {"type": "string"},
                "title": {"type": "string"},
                "width": {"type": "string"},
                "summary": {"type": "string"},
                "message": {"type": "string"},
                "author": {"type": "string"},
            },
        },
    ),
    (
        "pocket_note_patch",
        "note.patch",
        True,
        "Apply atomic block patch operations to a document.",
        {
            "type": "object",
            "required": ["ref", "ops"],
            "properties": {
                "ref": {"type": "string"},
                "ops": {"type": "array"},
                "base_commit_id": {"type": "string"},
                "message": {"type": "string"},
                "author": {"type": "string"},
            },
        },
    ),
    (
        "pocket_note_propose",
        "proposal.create",
        True,
        "Submit a reviewable proposal for review/locked documents.",
        {
            "type": "object",
            "required": ["ref", "ops"],
            "properties": {
                "ref": {"type": "string"},
                "ops": {"type": "array"},
                "message": {"type": "string"},
                "author": {"type": "string"},
            },
        },
    ),
    (
        "pocket_comment_add",
        "comment.add",
        True,
        "Add a margin comment on a document, block, or inline quote.",
        {
            "type": "object",
            "required": ["ref", "body"],
            "properties": {
                "ref": {"type": "string"},
                "body": {"type": "string"},
                "block_id": {"type": "string"},
                "quote": {"type": "string"},
                "author": {"type": "string"},
            },
        },
    ),
    (
        "pocket_comment_reply",
        "comment.reply",
        True,
        "Reply to a comment thread with optional attached proposal.",
        {
            "type": "object",
            "required": ["comment_id", "body"],
            "properties": {
                "comment_id": {"type": "string"},
                "body": {"type": "string"},
                "proposal": {"type": "object"},
                "author": {"type": "string"},
            },
        },
    ),
)

TOOL_ROUTE_MAP = MappingProxyType(
    {
        name: (rpc_method, is_write)
        for name, rpc_method, is_write, _, _ in TOOL_SPECS
    }
)


def _rpc_error(req_id, code: int, message: str) -> dict:
    return dict(
        jsonrpc=JSONRPC_VERSION,
        id=req_id,
        error=dict(code=code, message=message),
    )


def list_mcp_tools() -> list[dict]:
    return [
        dict(name=name, description=desc, inputSchema=schema)
        for name, _, _, desc, schema in TOOL_SPECS
    ]


async def handle_mcp_request(
    rpc, req, *, default_author: str = "@mcp-agent"
) -> dict | None:
    if not isinstance(req, dict):
        return _rpc_error(None, -32600, "Invalid Request: expected JSON object")
    if "id" not in req:
        return None
    req_id = req.get("id")
    method = req.get("method", "")
    if method == "ping":
        return dict(jsonrpc=JSONRPC_VERSION, id=req_id, result=dict())
    if method == "initialize":
        return dict(
            jsonrpc=JSONRPC_VERSION,
            id=req_id,
            result=dict(
                protocolVersion=PROTOCOL_VERSION,
                capabilities=dict(tools=dict()),
                serverInfo=dict(SERVER_INFO),
            ),
        )
    if method == "tools/list":
        return dict(
            jsonrpc=JSONRPC_VERSION,
            id=req_id,
            result=dict(tools=list_mcp_tools()),
        )
    if method == "tools/call":
        raw_params = req.get("params")
        if raw_params is None:
            raw_params = dict()
        if not isinstance(raw_params, dict):
            return _rpc_error(req_id, -32602, "params must be an object")
        return await _handle_tool_call(
            rpc, req_id, raw_params, default_author=default_author
        )
    return _rpc_error(req_id, -32601, f"Unknown MCP method: {method}")


async def _handle_tool_call(
    rpc, req_id, params: dict, *, default_author: str
) -> dict:
    name = str(params.get("name", ""))
    route = TOOL_ROUTE_MAP.get(name)
    if route is None:
        return _rpc_error(req_id, -32602, f"Unknown tool: {name}")
    raw_args = params.get("arguments")
    if raw_args is None:
        raw_args = dict()
    if not isinstance(raw_args, dict):
        return _rpc_error(req_id, -32602, "arguments must be an object")
    arguments = dict(raw_args)
    if route[1]:
        raw_author = str(arguments.get("author") or "").strip()
        if not raw_author.startswith("@"):
            arguments["author"] = default_author
    try:
        data = await rpc.call(
            route[0], arguments, f"mcp_{uuid4().hex}" if route[1] else None
        )
        rendered = json.dumps(data, ensure_ascii=False, indent=2)
        result = dict(
            content=[dict(type="text", text=rendered)], isError=False
        )
    except (CliError, RpcError, OSError, ValueError) as exc:
        msg = str(exc) or getattr(exc, "message", exc.__class__.__name__)
        result = dict(content=[dict(type="text", text=msg)], isError=True)
    return dict(jsonrpc=JSONRPC_VERSION, id=req_id, result=result)


async def run_stdio_mcp(rpc, *, default_author: str = "@mcp-agent") -> dict:
    loop = asyncio.get_running_loop()
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        raw = line.strip()
        if not raw:
            continue
        try:
            req = json.loads(raw)
        except ValueError:
            resp = _rpc_error(None, -32700, "Parse error: invalid JSON")
        else:
            resp = await handle_mcp_request(
                rpc, req, default_author=default_author
            )
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return dict(stopped=True)
