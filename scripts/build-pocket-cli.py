#!/usr/bin/env python3
"""Package a distributable pocket CLI with a baked-in default server URL."""

import argparse
from pathlib import Path
import shutil
import tempfile
import zipapp

CLI_MODULES = (
    "__init__.py",
    "cli.py",
    "cli_commands.py",
    "cli_defaults.py",
    "cli_notes.py",
    "cli_notes_collab.py",
    "cli_profile.py",
    "cli_skill.py",
    "cli_sync.py",
    "errors.py",
    "mcp_server.py",
    "namespace.py",
    "notes_blocks.py",
    "notes_diff.py",
    "notes_dsl.py",
    "notes_views.py",
    "qr_util.py",
    "validators.py",
)


def bake_defaults(target_file: Path, server_url: str) -> None:
    clean = server_url.strip().rstrip("/")
    text = target_file.read_text(encoding="utf-8")
    updated = text.replace(
        'BAKED_SERVER_URL = ""', f'BAKED_SERVER_URL = "{clean}"', 1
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
            if src.is_file():
                shutil.copy2(src, pkg_dir / name)
        bake_defaults(pkg_dir / "cli_defaults.py", server_url)
        if skill_src.is_file():
            dst_skill = stage / "skills" / "pocket" / "SKILL.md"
            dst_skill.parent.mkdir(parents=True)
            shutil.copy2(skill_src, dst_skill)
        output.parent.mkdir(parents=True, exist_ok=True)
        zipapp.create_archive(
            stage,
            target=output,
            interpreter="/usr/bin/env python3",
            main="pocket_cloud.cli:main",
        )
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description="Build pocket CLI zipapp")
    parser.add_argument("--url", required=True, help="Baked server base URL")
    parser.add_argument(
        "--out", default="dist/pocket.pyz", help="Output zipapp path"
    )
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    out = build_zipapp(
        root_dir=root, server_url=args.url, output=root / args.out
    )
    print(f"Built pocket CLI -> {out} (default URL: {args.url})")


if __name__ == "__main__":
    main()
