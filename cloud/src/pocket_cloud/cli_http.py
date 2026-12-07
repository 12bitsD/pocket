"""HTTP client abstraction (httpx with zero-dep stdlib urllib fallback)."""

import asyncio
from contextlib import asynccontextmanager
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .errors import CliError

try:
    import httpx

    HTTP_ERRORS = (httpx.HTTPError, OSError)
except ImportError:
    httpx = None
    HTTP_ERRORS = (URLError, OSError)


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
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return _StdlibResponse(resp.status, raw)
    except HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        return _StdlibResponse(err.code, raw)


def _dump_json(obj: dict) -> bytes:
    return json.dumps(obj).encode("utf-8")


class _StdlibAsyncClient:
    def __init__(self, timeout: float = 10.0):
        self.timeout = timeout

    async def get(self, url: str, headers: dict | None = None):
        req = Request(url, headers=dict(headers or {}), method="GET")
        return await asyncio.to_thread(_urllib_send, req, self.timeout)

    async def post(
        self, url: str, *, json: dict | None = None, headers: dict | None = None
    ):
        hdrs = {"Content-Type": "application/json", **dict(headers or {})}
        payload = None if json is None else _dump_json(json)
        req = Request(url, data=payload, headers=hdrs, method="POST")
        return await asyncio.to_thread(_urllib_send, req, self.timeout)


@asynccontextmanager
async def open_http_client(timeout: float = 10.0):
    if httpx is not None:
        async with httpx.AsyncClient(timeout=timeout) as client:
            yield client
        return
    yield _StdlibAsyncClient(timeout=timeout)


def parse_rpc_data(response) -> dict:
    try:
        payload = response.json()
    except ValueError as exc:
        raise CliError(
            f"Server returned non-JSON response ({response.status_code})"
        ) from exc
    if not isinstance(payload, dict) or "data" not in payload:
        raise CliError("Malformed RPC response from server")
    return payload["data"]


def _format_outline_text(data: dict) -> str:
    lines = [f"# {data.get('title', data.get('note_id', ''))}"]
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
