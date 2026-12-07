"""MCP tool specification registry for Pocket Notes & Calendar."""

from types import MappingProxyType

from .notes_blocks import BLOCK_WIDTHS, NOTE_KINDS, WRITE_POLICIES


def _str(extra: dict | None = None) -> dict:
    return {"type": "string", **(extra or {})}


def _schema(props: dict, required: list[str] | None = None) -> dict:
    out: dict = {"type": "object", "properties": props}
    if required:
        out["required"] = required
    return out


def _read_tools() -> tuple:
    view_p = _str({"enum": ["outline", "read", "raw"], "default": "read"})
    kind_p = _str({"enum": sorted(NOTE_KINDS)})
    int_p = {"type": "integer"}
    return (
        (
            "pocket_context_today", "context.today", False,
            "Get today's events, open todos, daily record outline, & comments.",
            _schema({"date": _str()}),
        ),
        (
            "pocket_note_search", "note.list", False,
            "Search Pocket Notes by query, kind, tag, or collection.",
            _schema({
                "q": _str(), "kind": kind_p, "tag": _str(),
                "collection": _str(), "limit": int_p,
            }),
        ),
        (
            "pocket_note_read", "note.get", False,
            "Read a note: view=outline|read|raw, ref=today|id|slug.",
            _schema({
                "ref": _str(), "view": view_p,
                "block_id": _str(), "commit_id": _str(),
            }, ["ref"]),
        ),
        (
            "pocket_note_history", "note.history", False,
            "List Git-like commit history for a document or daily record.",
            _schema({"ref": _str(), "limit": int_p}, ["ref"]),
        ),
    )


def _write_tools() -> tuple:
    width_p = _str({"enum": sorted(BLOCK_WIDTHS)})
    policy_p = _str({"enum": sorted(WRITE_POLICIES)})
    ops_p = {"type": "array", "items": {"type": "object"}}
    common = {"message": _str(), "author": _str(), "request_id": _str()}
    return (
        (
            "pocket_note_create", "note.create", True,
            "Create a new long-form document with Markdown or blocks.",
            _schema({
                "title": _str(), "slug": _str(), "collection": _str(),
                "tags": {"type": "array", "items": _str()},
                "write_policy": policy_p, "markdown": _str(), **common,
            }, ["title"]),
        ),
        (
            "pocket_note_append", "note.append", True,
            "Append Markdown, HTML canvas, or whiteboard DSL to a note.",
            _schema({
                "ref": _str(), "markdown": _str(), "html": _str(),
                "whiteboard_dsl": {"type": "object"}, "section": _str(),
                "title": _str(), "width": width_p, "summary": _str(),
                **common,
            }, ["ref"]),
        ),
        (
            "pocket_note_patch", "note.patch", True,
            "Apply atomic block patch operations to a document.",
            _schema({
                "ref": _str(), "ops": ops_p,
                "base_commit_id": _str(), **common,
            }, ["ref", "ops"]),
        ),
    )


def _proposal_tools() -> tuple:
    ops_p = {"type": "array", "items": {"type": "object"}}
    common = {"author": _str(), "request_id": _str()}
    return (
        (
            "pocket_note_propose", "proposal.create", True,
            "Submit a reviewable proposal for review/locked documents.",
            _schema({
                "ref": _str(), "ops": ops_p, "base_commit_id": _str(),
                "message": _str(), **common,
            }, ["ref", "ops"]),
        ),
        (
            "pocket_proposal_list", "proposal.list", False,
            "List open/merged/discarded proposals on a document.",
            _schema({"ref": _str(), "status": _str()}, ["ref"]),
        ),
    )


def _comment_tools() -> tuple:
    status_p = _str({"enum": ["open", "resolved"]})
    common = {"author": _str(), "request_id": _str()}
    return (
        (
            "pocket_comment_list", "comment.list", False,
            "List margin comments on a note or filtered by @mention/status.",
            _schema({"ref": _str(), "status": status_p, "mention": _str()}),
        ),
        (
            "pocket_comment_add", "comment.add", True,
            "Add a margin comment on a document, block, or inline quote.",
            _schema({
                "ref": _str(), "body": _str(), "block_id": _str(),
                "quote": _str(), **common,
            }, ["ref", "body"]),
        ),
        (
            "pocket_comment_reply", "comment.reply", True,
            "Reply to a comment thread with optional attached proposal.",
            _schema({
                "comment_id": _str(), "body": _str(),
                "proposal": {"type": "object"}, **common,
            }, ["comment_id", "body"]),
        ),
    )


TOOL_SPECS = (
    _read_tools() + _write_tools() + _proposal_tools() + _comment_tools()
)
TOOL_ROUTE_MAP = MappingProxyType(
    {
        name: (rpc_method, is_write)
        for name, rpc_method, is_write, _, _ in TOOL_SPECS
    }
)


def list_mcp_tools() -> list[dict]:
    return [
        dict(
            name=name,
            description=desc,
            inputSchema=schema,
            annotations=dict(readOnlyHint=not is_write),
        )
        for name, _, is_write, desc, schema in TOOL_SPECS
    ]
