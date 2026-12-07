from contextlib import suppress
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from .cli_defaults import (
    BAKED_SERVER_URL,
    DEFAULT_CONFIG_SUBPATH,
    FALLBACK_LOCAL_URL,
)
from .errors import CliError
from .namespace import DEFAULT_NAMESPACE, NAMESPACE_PATTERN


def resolve_config_path(env: dict) -> Path:
    explicit = env.get("POCKET_CONFIG", "").strip()
    if explicit:
        return Path(explicit).expanduser()
    home = env.get("HOME", "").strip()
    base = Path(home) if home else Path.home()
    return base / DEFAULT_CONFIG_SUBPATH


def load_profiles(path: Path) -> dict:
    if not path.is_file():
        return dict(active=None, profiles=dict())
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CliError(f"Corrupt profile config at {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise CliError(
            f"Corrupt profile config at {path}: expected JSON object"
        )
    profiles = data.get("profiles")
    if not isinstance(profiles, dict):
        profiles = dict()
    return dict(active=data.get("active"), profiles=profiles)


def save_profiles(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    fd = os.open(str(tmp_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(payload)
        with suppress(OSError):
            os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
    except (OSError, ValueError):
        with suppress(OSError):
            tmp_path.unlink(missing_ok=True)
        raise


def validate_base_url(raw: str) -> str:
    clean = str(raw or "").strip().rstrip("/")
    parsed = urlsplit(clean)
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or parsed.query
        or parsed.fragment
    ):
        raise CliError(
            f"Invalid server URL (expected http/https without query): {raw}"
        )
    return clean


def active_profile(env: dict) -> dict:
    store = load_profiles(resolve_config_path(env))
    name = store.get("active")
    if name and name in store["profiles"]:
        return dict(store["profiles"][name])
    return dict()


def profile_for_namespace(env: dict, namespace: str | None) -> dict:
    store = load_profiles(resolve_config_path(env))
    if namespace and namespace in store["profiles"]:
        return dict(store["profiles"][namespace])
    name = store.get("active")
    if name and name in store["profiles"]:
        return dict(store["profiles"][name])
    return dict()


def default_base_url(env: dict, prof: dict) -> str:
    return (
        env.get("POCKET_URL")
        or prof.get("base_url")
        or BAKED_SERVER_URL
        or FALLBACK_LOCAL_URL
    )


def validate_namespace(raw: str) -> str:
    ns = str(raw).strip().lower()
    if not NAMESPACE_PATTERN.fullmatch(ns):
        raise CliError(
            "Invalid namespace: must match [a-z0-9][a-z0-9_-]{0,31}"
        )
    return ns


def connect_profile(
    env: dict,
    *,
    namespace: str,
    base_url: str | None = None,
    token: str | None = None,
    author: str | None = None,
) -> dict:
    clean_ns = validate_namespace(namespace)
    path = resolve_config_path(env)
    store = load_profiles(path)
    prev = store["profiles"].get(clean_ns, dict())
    resolved_url = validate_base_url(
        base_url
        or env.get("POCKET_URL")
        or prev.get("base_url")
        or BAKED_SERVER_URL
        or FALLBACK_LOCAL_URL
    )
    entry = dict(
        namespace=clean_ns,
        base_url=resolved_url,
        token=token if token is not None else prev.get("token"),
        author=author if author is not None else prev.get("author", "me"),
    )
    store["profiles"][clean_ns] = entry
    store["active"] = clean_ns
    save_profiles(path, store)
    return dict(
        connected=True,
        config_path=str(path),
        namespace=clean_ns,
        base_url=resolved_url,
        author=entry["author"],
        has_token=bool(entry["token"]),
    )


def switch_profile(env: dict, namespace: str) -> dict:
    clean_ns = validate_namespace(namespace)
    path = resolve_config_path(env)
    store = load_profiles(path)
    if clean_ns not in store["profiles"]:
        raise CliError(
            f"Profile '{clean_ns}' not found. Run: pocket connect {clean_ns}"
        )
    store["active"] = clean_ns
    save_profiles(path, store)
    prof = store["profiles"][clean_ns]
    return dict(
        active=clean_ns,
        base_url=prof.get("base_url", ""),
        author=prof.get("author", "me"),
    )


def add_profile_parsers(groups, json_parent) -> None:
    conn = groups.add_parser("connect", parents=[json_parent])
    conn.add_argument("target_namespace")
    conn.add_argument("--url", dest="connect_url", default=None)
    conn.add_argument("--token", dest="connect_token", default=None)
    conn.add_argument(
        "--token-stdin", dest="token_stdin", action="store_true"
    )
    conn.add_argument("--author", dest="connect_author", default=None)
    conn.set_defaults(handler=handle_connect, uses_http=False)

    use_p = groups.add_parser("use", parents=[json_parent])
    use_p.add_argument("target_namespace")
    use_p.set_defaults(handler=handle_use, uses_http=False)

    who = groups.add_parser("whoami", parents=[json_parent])
    who.set_defaults(handler=handle_whoami, uses_http=False)


async def handle_connect(args, rt) -> dict:
    token = args.connect_token
    if getattr(args, "token_stdin", False):
        token = sys.stdin.read().strip()
        if not token:
            raise CliError("Empty token on stdin")
    return connect_profile(
        rt.env,
        namespace=args.target_namespace,
        base_url=args.connect_url or args.base_url,
        token=token,
        author=args.connect_author,
    )


async def handle_use(args, rt) -> dict:
    return switch_profile(rt.env, args.target_namespace)


async def handle_whoami(args, rt) -> dict:
    _ = args
    ns = rt.target.namespace or DEFAULT_NAMESPACE
    prof = profile_for_namespace(rt.env, ns)
    author = rt.env.get("POCKET_AUTHOR") or prof.get("author", "me")
    return dict(
        namespace=ns,
        base_url=rt.target.base_url,
        author=author,
        has_token=bool(rt.target.token),
        baked_default_url=BAKED_SERVER_URL or None,
    )
