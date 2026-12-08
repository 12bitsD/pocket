import argparse
import asyncio
from dataclasses import dataclass, replace
import json
import os
from pathlib import Path
import sys
from uuid import uuid4

from .cli_commands import (
    add_domain_parsers,
    format_table,
    rpc_read,
    rpc_write,
)
from .cli_format import format_notes_output
from .cli_http import (
    HTTP_ERRORS,
    RpcClient,
    format_http_error,
    open_http_client,
    parse_rpc_data,
)
from .cli_notes import add_notes_parsers
from .cli_profile import (
    active_profile,
    add_profile_parsers,
    default_base_url,
    validate_base_url,
)
from .cli_skill import add_skill_parsers
from .cli_sync import add_sync_parsers
from .errors import CliError, RpcError
from .mcp_server import run_stdio_mcp
from .namespace import DEFAULT_NAMESPACE, NAMESPACE_PATTERN


@dataclass(frozen=True)
class Target:
    base_url: str
    token: str | None
    namespace: str = DEFAULT_NAMESPACE
    ws_connect: object = None
    author: str = ""


@dataclass(frozen=True)
class CliRuntime:
    target: Target
    rpc: object
    new_request_id: object
    env: dict = None


__all__ = (
    "CliRuntime", "RpcClient", "Target", "format_http_error", "parse_rpc_data"
)


def build_parser():
    json_parent = argparse.ArgumentParser(add_help=False)
    json_parent.add_argument("--json", dest="json_output", action="store_true")
    json_parent.add_argument("--base-url", dest="sub_base_url", default=None)
    json_parent.add_argument("--namespace", dest="sub_namespace", default=None)
    json_parent.add_argument(
        "--timeout", dest="sub_timeout", type=float, default=None
    )

    parser = argparse.ArgumentParser(prog="pocket")
    parser.add_argument("--json", dest="root_json", action="store_true")
    parser.add_argument("--base-url", dest="base_url", default=None)
    parser.add_argument("--namespace", dest="namespace", default=None)
    parser.add_argument(
        "--timeout", dest="timeout", type=float, default=10.0
    )
    parser.set_defaults(uses_http=True, is_watch=False, is_serve=False)
    groups = parser.add_subparsers(dest="group", required=True)
    groups.add_parser("serve").set_defaults(is_serve=True, uses_http=False)
    groups.add_parser("status", parents=[json_parent]).set_defaults(
        handler=handle_status
    )
    add_profile_parsers(groups, json_parent)
    add_skill_parsers(groups, json_parent)
    add_pair_parsers(groups, json_parent)
    add_token_parsers(groups, json_parent)
    add_agent_parsers(groups, json_parent)
    add_domain_parsers(groups, json_parent)
    add_notes_parsers(groups, json_parent)
    add_sync_parsers(groups, json_parent)
    groups.add_parser("mcp", parents=[json_parent]).set_defaults(
        handler=handle_mcp, is_watch=True
    )
    return parser


def parse_cli_args(argv):
    args = build_parser().parse_args(argv)
    args.json_output = bool(
        getattr(args, "root_json", False) or getattr(args, "json_output", False)
    )
    if getattr(args, "sub_base_url", None):
        args.base_url = args.sub_base_url
    if getattr(args, "sub_namespace", None):
        args.namespace = args.sub_namespace
    if getattr(args, "sub_timeout", None) is not None:
        args.timeout = args.sub_timeout
    return args


def add_pair_parsers(groups, json_parent):
    pair = groups.add_parser("pair").add_subparsers(
        dest="action", required=True
    )
    pair.add_parser("create", parents=[json_parent]).set_defaults(
        handler=rpc_write("pairing.create")
    )
    claim = pair.add_parser("claim", parents=[json_parent])
    claim.add_argument("code")
    claim.add_argument("--name", required=True)
    claim.set_defaults(handler=handle_pair_claim)


def add_token_parsers(groups, json_parent):
    token = groups.add_parser("token").add_subparsers(
        dest="action", required=True
    )
    create = token.add_parser("create", parents=[json_parent])
    create.add_argument("--kind", choices=["web", "agent"], required=True)
    create.add_argument("--label", required=True)
    create.add_argument("--scopes", default="")
    create.set_defaults(handler=handle_token_create)
    token.add_parser("list", parents=[json_parent]).set_defaults(
        handler=rpc_read("token.list")
    )
    revoke = token.add_parser("revoke", parents=[json_parent])
    revoke.add_argument("token_id")
    revoke.set_defaults(handler=rpc_write("token.revoke", "token_id"))


def add_agent_parsers(groups, json_parent):
    agent = groups.add_parser("agent").add_subparsers(
        dest="action", required=True
    )
    set_parser = agent.add_parser("set", parents=[json_parent])
    set_parser.add_argument("agent_id")
    set_parser.add_argument("--url", required=True)
    set_parser.add_argument("--key")
    set_parser.add_argument("--name")
    set_parser.set_defaults(handler=handle_agent_set)
    agent.add_parser("list", parents=[json_parent]).set_defaults(
        handler=rpc_read("agent.list")
    )
    revoke = agent.add_parser("revoke", parents=[json_parent])
    revoke.add_argument("agent_id")
    revoke.set_defaults(handler=rpc_write("agent.revoke", "agent_id"))


def _print_cli_result(data, args) -> None:
    json_mode = getattr(args, "json_output", False)
    if args.is_watch:
        if not json_mode and getattr(args, "limit", None) == 0:
            print(
                "latest_seq=%d replayed=%d"
                % (data["latest_seq"], data["replayed"])
            )
        return
    if json_mode:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return
    formatted = format_notes_output(data)
    if formatted is not None:
        print(formatted, end="")
        return
    print(format_table(data))


async def run_with_args(args, target: Target, client, env=None):
    if args.is_serve:
        raise CliError("serve is available only from the process entry point")
    safe_env = env if env is not None else {}
    resolved_author = str(
        target.author or safe_env.get("POCKET_AUTHOR") or ""
    ).strip()
    default_src = "agent" if resolved_author.startswith("@") else None
    rpc = (
        RpcClient(client, target, default_source=default_src)
        if client is not None
        else None
    )
    rt = CliRuntime(target, rpc, new_request_id, safe_env)
    data = await args.handler(args, rt)
    _print_cli_result(data, args)
    return data


def _resolve_target_namespace(env, args, prof) -> str:
    raw_ns = (
        getattr(args, "namespace", None)
        or env.get("POCKET_NAMESPACE")
        or prof.get("namespace")
        or DEFAULT_NAMESPACE
    )
    namespace = str(raw_ns).strip().lower()
    needs_strict = getattr(args, "uses_http", True) or getattr(
        args, "is_watch", False
    )
    if NAMESPACE_PATTERN.fullmatch(namespace):
        return namespace
    if needs_strict:
        raise CliError(
            "Invalid namespace: must match [a-z0-9][a-z0-9_-]{0,31}"
        )
    return DEFAULT_NAMESPACE


def build_target(env, args=None, ws_connect=None) -> Target:
    prof = active_profile(env)
    namespace = _resolve_target_namespace(env, args, prof)
    raw_url = getattr(args, "base_url", None) or default_base_url(env, prof)
    base_url = (
        validate_base_url(raw_url)
        if getattr(args, "uses_http", True)
        else str(raw_url).rstrip("/")
    )
    token = env.get("POCKET_TOKEN") or prof.get("token")
    author = str(
        env.get("POCKET_AUTHOR") or prof.get("author") or ""
    ).strip()
    return Target(
        base_url=base_url,
        token=token,
        namespace=namespace,
        ws_connect=ws_connect,
        author=author,
    )


async def run_with_client(args, target: Target, client=None, env=None):
    if client is not None or not args.uses_http:
        return await run_with_args(args, target, client, env=env)
    timeout = float(getattr(args, "timeout", 10.0) or 10.0)
    if timeout <= 0:
        raise CliError("--timeout must be greater than 0")
    async with open_http_client(timeout=timeout) as owned_client:
        return await run_with_args(args, target, owned_client, env=env)


async def run(argv, env, client=None, ws_connect=None):
    args = parse_cli_args(argv)
    target = build_target(env, args, ws_connect)
    return await run_with_client(args, target, client, env=env)


async def handle_mcp(args, rt: CliRuntime):
    _ = args
    author = (
        rt.target.author
        or rt.env.get("POCKET_AUTHOR")
        or "@mcp-agent"
    )
    if not str(author).startswith("@"):
        author = f"@{author}"
    return await run_stdio_mcp(rt.rpc, default_author=author)


async def handle_status(args, rt: CliRuntime):
    _ = args
    try:
        response = await rt.rpc.client.get(f"{rt.target.base_url}/healthz")
        response.raise_for_status()
        health = response.json()
    except (*HTTP_ERRORS, ValueError) as exc:
        raise CliError(f"Health check failed: {exc}") from exc
    identity = await rt.rpc.call("auth.status", dict())
    return dict(health=health, identity=identity)


async def handle_pair_claim(args, rt: CliRuntime):
    public_rpc = RpcClient(rt.rpc.client, replace(rt.target, token=None))
    params = dict(code=args.code, name=args.name)
    return await public_rpc.call("pairing.claim", params, rt.new_request_id())


async def handle_token_create(args, rt: CliRuntime):
    scopes = [value for value in args.scopes.split(",") if value]
    params = dict(kind=args.kind, label=args.label, scopes=scopes)
    return await rt.rpc.call("token.create", params, rt.new_request_id())


async def handle_agent_set(args, rt: CliRuntime):
    params = dict(
        agent_id=args.agent_id,
        name=args.name or args.agent_id,
        endpoint_url=args.url,
        credential=args.key,
    )
    return await rt.rpc.call("agent.set", params, rt.new_request_id())


def new_request_id():
    return f"req_{uuid4().hex}"


def resolve_notes_web_dir(env) -> str:
    raw = env.get("POCKET_NOTES_WEB_DIR", "").strip()
    if raw.lower() in ("off", "none", "disabled"):
        return ""
    return raw or str(Path(__file__).resolve().parents[2] / "web" / "notes")


def load_config(env):
    from .config import Settings
    from .crypto import encryption_key

    try:
        settings = Settings(
            database_url=env["DATABASE_URL"],
            bootstrap_key=env["POCKET_BOOTSTRAP_KEY"],
            secret_key=env["POCKET_SECRET_KEY"],
            public_url=env.get("POCKET_PUBLIC_URL", "http://127.0.0.1:8787"),
            allow_http_loopback=env.get("POCKET_ALLOW_HTTP_LOOPBACK") == "true",
            releases_dir=env.get("POCKET_RELEASES_DIR", "").strip(),
            assets_dir=env.get("POCKET_ASSETS_DIR", "").strip(),
            feishu_app_id=env.get("POCKET_FEISHU_APP_ID", "").strip(),
            feishu_app_secret=env.get("POCKET_FEISHU_APP_SECRET", "").strip(),
            notes_web_dir=resolve_notes_web_dir(env),
        )
    except KeyError as error:
        raise CliError(
            "Missing configuration: %s" % str(error.args[0])
        ) from error
    if not settings.bootstrap_key:
        raise CliError("POCKET_BOOTSTRAP_KEY must not be empty")
    try:
        encryption_key(settings.secret_key)
    except (ValueError, TypeError) as error:
        raise CliError(str(error)) from error
    return settings


def _run_server(env: dict) -> None:
    try:
        import uvicorn
        from .app import create_app
    except ImportError as exc:
        raise CliError(
            "Server dependencies unavailable in standalone CLI package"
        ) from exc
    settings = load_config(env)
    raw_port = env.get("POCKET_PORT", "8787")
    try:
        port = int(raw_port)
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError as exc:
        raise CliError(f"Invalid POCKET_PORT: {raw_port}") from exc
    uvicorn.run(
        create_app(settings), host="0.0.0.0", port=port, ws_max_size=65536
    )


def main():
    env = dict(os.environ)
    args = parse_cli_args(sys.argv[1:])
    try:
        if args.is_serve:
            _run_server(env)
        else:
            asyncio.run(run_with_client(args, build_target(env, args), env=env))
    except (CliError, RpcError) as error:
        print("pocket: %s" % str(error), file=sys.stderr)
        raise SystemExit(1)
    except KeyboardInterrupt:
        raise SystemExit(130)


if __name__ == "__main__":
    main()
