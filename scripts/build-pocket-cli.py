#!/usr/bin/env python3
"""Package a distributable pocket CLI with a baked-in default server URL."""

import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile
from urllib.parse import urlsplit
import zipapp

CLI_MODULES = (
    "__init__.py",
    "cli.py",
    "cli_commands.py",
    "cli_defaults.py",
    "cli_format.py",
    "cli_http.py",
    "cli_notes.py",
    "cli_notes_collab.py",
    "cli_notes_sync.py",
    "cli_profile.py",
    "cli_skill.py",
    "cli_sync.py",
    "errors.py",
    "mcp_server.py",
    "mcp_tools.py",
    "namespace.py",
    "notes_blocks.py",
    "notes_dsl.py",
    "notes_views.py",
    "qr_util.py",
    "validators.py",
)


def bake_defaults(target_file: Path, server_url: str) -> None:
    clean = server_url.strip().rstrip("/")
    if not clean:
        return
    parsed = urlsplit(clean)
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError(f"Invalid server URL (expected http/https): {clean}")
    text = target_file.read_text(encoding="utf-8")
    marker = 'BAKED_SERVER_URL = ""'
    if marker not in text:
        raise RuntimeError(f"Marker missing in {target_file}")
    updated = text.replace(
        marker, f"BAKED_SERVER_URL = {json.dumps(clean)}", 1
    )
    target_file.write_text(updated, encoding="utf-8")


def build_zipapp(*, root_dir: Path, server_url: str, output: Path) -> Path:
    src_pkg = root_dir / "cloud" / "src" / "pocket_cloud"
    skill_src = root_dir / "skills" / "pocket" / "SKILL.md"
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        pkg_dir = stage / "pocket_cloud"
        pkg_dir.mkdir(parents=True)
        for name in CLI_MODULES:
            src = src_pkg / name
            if not src.is_file():
                raise FileNotFoundError(f"Missing CLI module: {src}")
            shutil.copy2(src, pkg_dir / name)
        bake_defaults(pkg_dir / "cli_defaults.py", server_url)
        if not skill_src.is_file():
            raise FileNotFoundError(f"Missing skill file: {skill_src}")
        shutil.copy2(skill_src, pkg_dir / "SKILL.md")
        output.parent.mkdir(parents=True, exist_ok=True)
        zipapp.create_archive(
            stage,
            target=output,
            interpreter="/usr/bin/env python3",
            main="pocket_cloud.cli:main",
            compressed=True,
        )
        os.chmod(output, 0o755)
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description="Build pocket CLI zipapp")
    parser.add_argument(
        "--url", default="", help="Optional baked server base URL"
    )
    parser.add_argument(
        "--out", default="dist/pocket.pyz", help="Output zipapp path"
    )
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    out_path = Path(args.out)
    resolved_out = (
        out_path if out_path.is_absolute() else (Path.cwd() / out_path)
    )
    out = build_zipapp(
        root_dir=root, server_url=args.url, output=resolved_out
    )
    print(f"Built pocket CLI -> {out} (default URL: {args.url})")


if __name__ == "__main__":
    main()
