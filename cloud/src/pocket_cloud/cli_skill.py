from importlib import resources
from pathlib import Path
from types import MappingProxyType

from .errors import CliError

SKILL_TARGETS = MappingProxyType(
    {
        "codex": Path(".codex/skills/pocket/SKILL.md"),
        "claude": Path(".claude/skills/pocket/SKILL.md"),
        "cursor": Path(".cursor/skills/pocket/SKILL.md"),
        "agents": Path(".agents/skills/pocket/SKILL.md"),
    }
)

BUNDLED_SKILL_FALLBACK = """---
name: pocket
description: Operate Pocket Notes and Pocket Calendar (daily records, academic docs, HTML interactive canvases, whiteboards, margin comments, Git history/proposals, events, and todos) via the pocket CLI or zero-CLI HTTP fallback.
---

# Pocket Agent Skill

## 1. Connect Once by Namespace
```bash
pocket connect <namespace>
# Optional scoped agent token + Git commit author:
pocket connect <namespace> --token pck_... --author @work-agent
pocket whoami
```

## 2. Progressive Reading (Save Tokens!)
1. Always start with `pocket context today --json` or `pocket note read <ref> --view outline`.
2. Use `pocket note read <ref>` (default `read` view; `{ref}` accepts `today`, `yesterday`, `YYYY-MM-DD`, `note_id`, or `slug`) for clean anchored Markdown where large HTML canvases & whiteboards are folded into single-line summaries.
3. Only call `pocket note read <ref> --view raw --block <blk_id>` when modifying that specific canvas/whiteboard.

## 3. Writing, Comments & Editing Discipline
- **Daily stream / brief**: `pocket note append today "..." -m "commit msg"`
- **HTML interactive canvas**: `pocket note append today --html ./brief.html --title "Daily Brief" --width wide --summary "3 key takeaways" -m "Deliver brief"`
- **Whiteboard from semantic DSL**: `pocket note append <ref> --board-dsl ./arch.json --title "Architecture" -m "Add architecture board"`
- **Long-doc surgical edits**: prefer `pocket note pull <ref> -o ./draft/` -> edit locally -> `pocket note push ./draft/ -m "..." [--propose]` OR `pocket note patch`.
- **Comments**: `pocket note comment add <ref> "..." [--block <id>] [--quote "..."]` and `pocket note comment reply <comment_id> "..." [--propose ./patch.json]`.
- **Respect human guardrails**: if an error returns `DOC_LOCKED`, re-run with `--propose` instead of forcing an overwrite.

## 4. Pocket Paper-Ink HTML Canvas Rules
- Never use purple/indigo gradients or cold pure black `#000`.
- Prefer injected theme CSS variables: `var(--paper)`, `var(--subtle)`, `var(--card)`, `var(--ink)`, `var(--ink-2)`, `var(--ink-3)`, `var(--border)`, `var(--rule)`, `var(--vermilion)`, `var(--vermilion-wash)`, `var(--pine)`, `var(--sans)`, `var(--serif)`, `var(--mono)`.
- Always supply `--summary` so search and other agents never need to parse raw HTML.

## 5. MCP Native Tools (`pocket mcp`)
Run `pocket mcp` for a stdlib JSON-RPC 2.0 stdio MCP server exposing `pocket_context_today`, `pocket_note_search`, `pocket_note_read`, `pocket_note_create`, `pocket_note_append`, `pocket_note_patch`, `pocket_note_history`, `pocket_note_propose`, `pocket_proposal_list`, `pocket_comment_list`, `pocket_comment_add`, and `pocket_comment_reply`.

## 6. Zero-CLI HTTP Fallback
When the CLI is unavailable, call `GET /v1/agent/guide` with `X-Pocket-Namespace: <namespace>` for live endpoint reference, `GET /v1/agent/context/today`, `GET /v1/notes/{ref}?view=read` (`Accept: text/markdown`), and `POST /v1/notes/{ref}/append` (`Content-Type: text/markdown` or `text/html`).
"""


def _read_bundled_skill() -> str | None:
    try:
        bundled = resources.files("pocket_cloud").joinpath("SKILL.md")
        if bundled.is_file():
            return bundled.read_text(encoding="utf-8")
        return None
    except (OSError, TypeError, AttributeError):
        return None


def load_skill_text() -> str:
    bundled = _read_bundled_skill()
    if bundled is not None:
        return bundled
    parents = Path(__file__).resolve().parents
    if len(parents) > 3:
        repo_skill = parents[3] / "skills" / "pocket" / "SKILL.md"
        if repo_skill.is_file():
            return repo_skill.read_text(encoding="utf-8")
    return BUNDLED_SKILL_FALLBACK


def install_skill(
    target: str, *, home_dir: Path | None = None, custom_path: str | None = None
) -> dict:
    if custom_path:
        dest = Path(custom_path).expanduser()
        reported_target = "custom"
    else:
        rel = SKILL_TARGETS.get(target)
        if rel is None:
            raise CliError(f"Unknown skill target: {target}")
        base = home_dir if home_dir is not None else Path.home()
        dest = base / rel
        reported_target = target
    dest.parent.mkdir(parents=True, exist_ok=True)
    text = load_skill_text()
    dest.write_text(text, encoding="utf-8")
    return dict(
        installed=True,
        target=reported_target,
        path=str(dest),
        bytes=len(text.encode("utf-8")),
    )


def add_skill_parsers(groups, json_parent) -> None:
    skill = groups.add_parser("skill").add_subparsers(
        dest="action", required=True
    )
    skill.add_parser("print", parents=[json_parent]).set_defaults(
        handler=handle_skill_print, uses_http=False
    )
    inst = skill.add_parser("install", parents=[json_parent])
    inst.add_argument(
        "--target",
        default="agents",
        choices=sorted(SKILL_TARGETS),
    )
    inst.add_argument("--path", default=None)
    inst.set_defaults(handler=handle_skill_install, uses_http=False)


async def handle_skill_print(args, rt) -> dict:
    _ = args, rt
    return dict(skill_markdown=load_skill_text())


async def handle_skill_install(args, rt) -> dict:
    home = rt.env.get("HOME", "").strip()
    home_dir = Path(home) if home else None
    return install_skill(
        args.target, home_dir=home_dir, custom_path=args.path
    )
