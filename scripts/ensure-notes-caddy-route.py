#!/usr/bin/env python3
"""Idempotently route /notes* to pocket-cloud in the Pocket Caddy site."""

import argparse
import json
from pathlib import Path
import re
import sys

QUOTED_RE = re.compile(r'"[^"\\]*(?:\\.[^"\\]*)*"')
NOTES_PATH_RE = re.compile(r"/notes(?:\*|/|\b)")
ROUTE_BLOCK_RE = re.compile(r"^\s*route\s*\{\s*$")


def strip_quoted(line: str) -> str:
    return QUOTED_RE.sub('""', line).split("#", 1)[0]


def find_block_end(lines: list[str], start: int) -> int:
    depth = 0
    for idx in range(start, len(lines)):
        code = strip_quoted(lines[idx])
        depth += code.count("{") - code.count("}")
        if depth <= 0:
            return idx
    raise ValueError(f"Unclosed Caddy block starting at line {start + 1}")


def find_site_block(lines: list[str], host: str) -> tuple[int, int]:
    depth = 0
    for idx, line in enumerate(lines):
        code = strip_quoted(line)
        if depth == 0 and host in code and "{" in code:
            return idx, find_block_end(lines, idx)
        depth += code.count("{") - code.count("}")
    raise ValueError(f"No Caddy site block found for host {host}")


def already_proxies_notes(body: list[str], upstream: str) -> bool:
    catch_all = re.compile(rf"^\s*reverse_proxy\s+{re.escape(upstream)}\s*$")
    depth = 0
    for line in body:
        code = strip_quoted(line)
        if NOTES_PATH_RE.search(code):
            return True
        if depth == 0 and catch_all.match(code):
            return True
        depth += code.count("{") - code.count("}")
    return False


def insertion_point(lines: list[str], start: int, end: int) -> tuple[int, str]:
    for idx in range(start + 1, end):
        code = strip_quoted(lines[idx])
        if not code.strip():
            continue
        if ROUTE_BLOCK_RE.match(code):
            return idx + 1, "\t\t"
        break
    return start + 1, "\t"


def ensure_notes_route(
    *, text: str, host: str, upstream: str = "127.0.0.1:8787"
) -> tuple[str, bool]:
    lines = text.splitlines()
    start, end = find_site_block(lines, host)
    if already_proxies_notes(lines[start + 1 : end], upstream):
        return text, False
    at, indent = insertion_point(lines, start, end)
    snippet = [
        f"{indent}handle /notes* {{",
        f"{indent}\treverse_proxy {upstream}",
        f"{indent}}}",
        "",
    ]
    updated = lines[:at] + snippet + lines[at:]
    newline = "\n" if text.endswith("\n") else ""
    return "\n".join(updated) + newline, True


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("caddyfile", type=Path)
    parser.add_argument("--host", required=True)
    parser.add_argument("--upstream", default="127.0.0.1:8787")
    args = parser.parse_args(argv)
    original = args.caddyfile.read_text(encoding="utf-8")
    updated, changed = ensure_notes_route(
        text=original, host=args.host, upstream=args.upstream
    )
    if changed:
        args.caddyfile.write_text(updated, encoding="utf-8")
    print(json.dumps({"changed": changed, "caddyfile": str(args.caddyfile)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
