"""HTTP client abstraction (httpx with zero-dep stdlib urllib fallback)."""

import asyncio
from contextlib import asynccontextmanager
import http.client
import json
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .errors import CliError

CLI_USER_AGENT = "pocket-cli/0.2.8"

try:
    import httpx

    HTTP_ERRORS = (httpx.HTTPError, OSError)
except ImportError:
    httpx = None
    HTTP_ERRORS = (URLError, http.client.HTTPException, OSError)


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, *args):
        _ = args
        return None


_STDLIB_OPENER = build_opener(_NoRedirectHandler())


class _StdlibResponse:
    def __init__(self, status_code: int, text: str):
        self.status_code = status_code
        self.text = text

    def json(self):
        return json.loads(self.text)

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise OSError(f"HTTP {self.status_code}: {self.text[:120]}")


def _urllib_send(req: Request, timeout: float) -> _StdlibResponse:
    try:
        with _STDLIB_OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return _StdlibResponse(resp.status, raw)
    except HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        return _StdlibResponse(err.code, raw)


def _dump_json(obj: dict) -> bytes:
    return json.dumps(obj, ensure_ascii=False).encode("utf-8")


class _StdlibAsyncClient:
    def __init__(self, timeout: float = 10.0):
        self.timeout = timeout

    async def get(self, url: str, headers: dict | None = None):
        hdrs = {"User-Agent": CLI_USER_AGENT, **dict(headers or {})}
        req = Request(url, headers=hdrs, method="GET")
        return await asyncio.to_thread(_urllib_send, req, self.timeout)

    async def post(
        self, url: str, *, json: dict | None = None, headers: dict | None = None
    ):
        hdrs = {
            "Content-Type": "application/json",
            "User-Agent": CLI_USER_AGENT,
            **dict(headers or {}),
        }
        payload = None if json is None else _dump_json(json)
        req = Request(url, data=payload, headers=hdrs, method="POST")
        return await asyncio.to_thread(_urllib_send, req, self.timeout)


@asynccontextmanager
async def open_http_client(timeout: float = 10.0):
    if httpx is not None:
        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            headers={"User-Agent": CLI_USER_AGENT},
        ) as client:
            yield client
        return
    yield _StdlibAsyncClient(timeout=timeout)


def format_http_error(response) -> str:
    try:
        parsed = response.json()
        raw_err = parsed.get("error") if isinstance(parsed, dict) else None
        error = raw_err if isinstance(raw_err, dict) else dict()
    except ValueError:
        error = dict()
    code = error.get("code", "")
    message = error.get("message", response.text)
    hint = error.get("hint")
    prefix = f"{response.status_code} {code}".strip()
    line = f"{prefix}: {message}"
    return f"{line}\nHint: {hint}" if hint else line


def parse_rpc_data(response) -> dict:
    try:
        payload = response.json()
    except ValueError as exc:
        snippet = str(getattr(response, "text", ""))[:120]
        raise CliError(
            f"Server returned non-JSON response ({response.status_code}): "
            f"{snippet}"
        ) from exc
    if not isinstance(payload, dict) or "data" not in payload:
        raise CliError("Malformed RPC response from server")
    return payload["data"]


class RpcClient:
    def __init__(self, client, target, *, default_source: str | None = None):
        self.client = client
        self.target = target
        self.default_source = default_source

    async def call(self, method, params, request_id=None, *, source=None):
        body = dict(params=params)
        if request_id is not None:
            body["request_id"] = request_id
        author = (
            str(params.get("author") or "").strip()
            if isinstance(params, dict)
            else ""
        )
        if source is not None:
            body["source"] = source
        elif author.startswith("@"):
            body["source"] = "agent"
        elif self.default_source:
            body["source"] = self.default_source
        headers = {"X-Pocket-Namespace": self.target.namespace}
        if self.target.token:
            headers["Authorization"] = f"Bearer {self.target.token}"
        url = f"{self.target.base_url}/v1/rpc/{method}"
        try:
            response = await self.client.post(url, json=body, headers=headers)
        except HTTP_ERRORS as exc:
            raise CliError(f"Request failed: {exc}") from exc
        if response.status_code >= 400:
            raise CliError(format_http_error(response))
        return parse_rpc_data(response)


def _format_outline_text(data: dict) -> str:
    title = data.get("title") or data.get("note_id", "")
    meta_parts = [
        p
        for p in (
            data.get("note_id"),
            data.get("head_commit_id"),
            data.get("write_policy"),
        )
        if p
    ]
    header = f"# {title}"
    if meta_parts:
        header += f" ({' · '.join(str(p) for p in meta_parts)})"
    lines = [header]
    for blk in data["blocks"]:
        lines.append(
            f"- {blk.get('id', '')} [{blk.get('kind', '')}] "
            f"{blk.get('preview', '')}"
        )
    return "\n".join(lines) + "\n"


def _format_raw_block(blk: dict) -> str:
    raw = str(blk.get("content") or blk.get("text") or "")
    return raw if raw.endswith("\n") else f"{raw}\n"


def format_notes_output(data) -> str | None:
    if not isinstance(data, dict):
        return None
    if "markdown" in data:
        return str(data["markdown"])
    if "skill_markdown" in data:
        return str(data["skill_markdown"])
    if isinstance(data.get("block"), dict):
        return _format_raw_block(data["block"])
    if "block_count" in data and isinstance(data.get("blocks"), list):
        return _format_outline_text(data)
    structured = ("commits", "changes", "proposals", "events")
    if len(data) > 1 and any(k in data for k in structured):
        return json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    return None
