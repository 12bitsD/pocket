from pathlib import Path

from .cli_notes_collab import (
    _author,
    _load_json_or_yaml,
    add_collab_note_parsers,
    read_push_dir,
    read_text_file,
    update_pull_meta,
    write_pull_dir,
)
from .errors import CliError
from .notes_blocks import markdown_to_blocks
from .notes_dsl import compile_whiteboard_dsl

FLAG_MESSAGE = "--message"
FLAG_AUTHOR = "--author"
FLAG_PROPOSE = "--propose"
FLAG_LIMIT = "--limit"
RPC_PROPOSAL_CREATE = "proposal.create"


def add_notes_parsers(groups, json_parent) -> None:
    ctx_p = groups.add_parser("context").add_subparsers(
        dest="action", required=True
    )
    today_p = ctx_p.add_parser("today", parents=[json_parent])
    today_p.add_argument("--date", default=None)
    today_p.set_defaults(handler=handle_context_today)

    note = groups.add_parser("note").add_subparsers(
        dest="action", required=True
    )
    _add_read_parsers(note, json_parent)
    _add_write_parsers(note, json_parent)
    _add_git_parsers(note, json_parent)
    add_collab_note_parsers(note, json_parent)


def _add_read_parsers(note, json_parent) -> None:
    lst = note.add_parser("list", parents=[json_parent])
    lst.add_argument("--kind", default=None)
    lst.add_argument("--tag", default=None)
    lst.add_argument("--collection", default=None)
    lst.add_argument(FLAG_LIMIT, type=int, default=None)
    lst.set_defaults(handler=handle_note_list)

    srch = note.add_parser("search", parents=[json_parent])
    srch.add_argument("query")
    srch.add_argument("--kind", default=None)
    srch.add_argument("--tag", default=None)
    srch.add_argument(FLAG_LIMIT, type=int, default=None)
    srch.set_defaults(handler=handle_note_search)

    rd = note.add_parser("read", parents=[json_parent])
    rd.add_argument("ref")
    rd.add_argument("--view", default=None, choices=["outline", "read", "raw"])
    rd.add_argument("--block", dest="block_id", default=None)
    rd.add_argument("--commit", dest="commit_id", default=None)
    rd.set_defaults(handler=handle_note_read)


def _add_write_parsers(note, json_parent) -> None:
    cr = note.add_parser("create", parents=[json_parent])
    cr.add_argument("--title", required=True)
    cr.add_argument("--slug", default=None)
    cr.add_argument("--collection", default="")
    cr.add_argument("--tags", default="")
    cr.add_argument("--policy", default="direct")
    cr.add_argument("--from-file", dest="from_file", default=None)
    cr.add_argument("--link-event", dest="link_event", default=None)
    cr.add_argument("-m", FLAG_MESSAGE, default="Create document")
    cr.add_argument(FLAG_AUTHOR, default=None)
    cr.set_defaults(handler=handle_note_create)

    ap = note.add_parser("append", parents=[json_parent])
    ap.add_argument("ref")
    ap.add_argument("text", nargs="?", default=None)
    ap.add_argument("--file", dest="text_file", default=None)
    ap.add_argument("--html", dest="html_file", default=None)
    ap.add_argument("--board-dsl", dest="board_dsl", default=None)
    ap.add_argument("--title", default="")
    ap.add_argument("--width", default="wide")
    ap.add_argument("--summary", default="")
    ap.add_argument("--section", default=None)
    ap.add_argument(FLAG_PROPOSE, action="store_true")
    ap.add_argument("-m", FLAG_MESSAGE, default="Append content")
    ap.add_argument(FLAG_AUTHOR, default=None)
    ap.set_defaults(handler=handle_note_append)

    pt = note.add_parser("patch", parents=[json_parent])
    pt.add_argument("ref")
    pt.add_argument("--ops-file", dest="ops_file", required=True)
    pt.add_argument("--base-commit", dest="base_commit", default=None)
    pt.add_argument(FLAG_PROPOSE, action="store_true")
    pt.add_argument("-m", FLAG_MESSAGE, default="Patch document")
    pt.add_argument(FLAG_AUTHOR, default=None)
    pt.set_defaults(handler=handle_note_patch)


def _add_git_parsers(note, json_parent) -> None:
    pl = note.add_parser("pull", parents=[json_parent])
    pl.add_argument("ref")
    pl.add_argument("-o", "--out", required=True)
    pl.set_defaults(handler=handle_note_pull)

    ps = note.add_parser("push", parents=[json_parent])
    ps.add_argument("dir_path")
    ps.add_argument(FLAG_PROPOSE, action="store_true")
    ps.add_argument("-m", FLAG_MESSAGE, default="Push local edits")
    ps.add_argument(FLAG_AUTHOR, default=None)
    ps.set_defaults(handler=handle_note_push)

    lg = note.add_parser("log", parents=[json_parent])
    lg.add_argument("ref")
    lg.add_argument(FLAG_LIMIT, type=int, default=20)
    lg.set_defaults(handler=handle_note_log)

    df = note.add_parser("diff", parents=[json_parent])
    df.add_argument("ref")
    df.add_argument("--from", dest="from_commit", default=None)
    df.add_argument("--to", dest="to_commit", default=None)
    df.set_defaults(handler=handle_note_diff)

    rv = note.add_parser("revert", parents=[json_parent])
    rv.add_argument("ref")
    rv.add_argument("commit_id")
    rv.add_argument("-m", FLAG_MESSAGE, default=None)
    rv.add_argument(FLAG_AUTHOR, default=None)
    rv.set_defaults(handler=handle_note_revert)


async def handle_context_today(args, rt) -> dict:
    params = dict(date=args.date) if args.date else dict()
    return await rt.rpc.call("context.today", params)


async def handle_note_list(args, rt) -> dict:
    pairs = (
        ("kind", args.kind),
        ("tag", args.tag),
        ("collection", args.collection),
        ("limit", args.limit),
    )
    params = {k: v for k, v in pairs if v is not None}
    return await rt.rpc.call("note.list", params)


async def handle_note_search(args, rt) -> dict:
    pairs = (
        ("q", args.query),
        ("kind", args.kind),
        ("tag", args.tag),
        ("limit", args.limit),
    )
    params = {k: v for k, v in pairs if v is not None}
    return await rt.rpc.call("note.list", params)


async def handle_note_read(args, rt) -> dict:
    view = args.view or ("raw" if args.block_id else "read")
    params: dict = dict(ref=args.ref, view=view)
    if args.block_id:
        params["block_id"] = args.block_id
    if args.commit_id:
        params["commit_id"] = args.commit_id
    return await rt.rpc.call("note.get", params)


async def handle_note_create(args, rt) -> dict:
    tags = [t.strip() for t in args.tags.split(",") if t.strip()]
    params: dict = dict(
        kind="doc",
        title=args.title,
        slug=args.slug,
        collection=args.collection,
        tags=tags,
        write_policy=args.policy,
        message=args.message,
        author=_author(rt, args.author),
    )
    if args.from_file:
        params["markdown"] = read_text_file(args.from_file)
    if args.link_event:
        params["link_event_id"] = args.link_event
    return await rt.rpc.call("note.create", params, rt.new_request_id())


def _resolve_append_source(args) -> tuple[str, object]:
    sources = (
        ("html", args.html_file),
        ("board_dsl", args.board_dsl),
        ("text_file", args.text_file),
        ("text", args.text),
    )
    chosen = [(k, v) for k, v in sources if v]
    if len(chosen) > 1:
        raise CliError("Provide only one of text, --file, --html, --board-dsl")
    if not chosen:
        raise CliError("Provide text, --file, --html, or --board-dsl")
    return chosen[0]


def _append_blocks_for_proposal(args) -> list[dict]:
    kind, value = _resolve_append_source(args)
    if kind == "html":
        return [
            dict(
                kind="html_canvas",
                width=args.width,
                summary=args.summary,
                content=read_text_file(str(value)),
                props=dict(title=args.title or "HTML 画板"),
            )
        ]
    if kind == "board_dsl":
        scene = compile_whiteboard_dsl(_load_json_or_yaml(str(value)))
        return [
            dict(
                kind="whiteboard",
                width=args.width,
                summary=args.summary or "Whiteboard diagram",
                content=scene,
                props=dict(title=args.title or "白板"),
            )
        ]
    raw_md = read_text_file(str(value)) if kind == "text_file" else str(value)
    return markdown_to_blocks(raw_md)


async def handle_note_append(args, rt) -> dict:
    if args.propose:
        op: dict = dict(op="append", blocks=_append_blocks_for_proposal(args))
        if args.section:
            op["section"] = args.section
        params = dict(
            ref=args.ref,
            ops=[op],
            message=args.message,
            author=_author(rt, args.author),
        )
        return await rt.rpc.call(
            RPC_PROPOSAL_CREATE, params, rt.new_request_id()
        )
    kind, value = _resolve_append_source(args)
    params = dict(
        ref=args.ref,
        message=args.message,
        author=_author(rt, args.author),
        width=args.width,
        summary=args.summary,
    )
    if args.title:
        params["title"] = args.title
    if args.section:
        params["section"] = args.section
    payload_map = {
        "html": lambda v: ("html", read_text_file(str(v))),
        "board_dsl": lambda v: ("whiteboard_dsl", _load_json_or_yaml(str(v))),
        "text_file": lambda v: ("markdown", read_text_file(str(v))),
        "text": lambda v: ("markdown", str(v)),
    }
    key, content = payload_map[kind](value)
    params[key] = content
    return await rt.rpc.call("note.append", params, rt.new_request_id())


async def handle_note_patch(args, rt) -> dict:
    raw = _load_json_or_yaml(args.ops_file, allow_list=True)
    ops = raw["ops"] if isinstance(raw, dict) and "ops" in raw else raw
    params: dict = dict(
        ref=args.ref, ops=ops, message=args.message,
        author=_author(rt, args.author),
    )
    if args.base_commit:
        params["base_commit_id"] = args.base_commit
    method = RPC_PROPOSAL_CREATE if args.propose else "note.patch"
    return await rt.rpc.call(method, params, rt.new_request_id())


async def handle_note_pull(args, rt) -> dict:
    data = await rt.rpc.call("note.get", dict(ref=args.ref, view="raw"))
    return write_pull_dir(Path(args.out), data)


async def handle_note_push(args, rt) -> dict:
    src_dir = Path(args.dir_path)
    meta, blocks = read_push_dir(src_dir)
    ref = meta.get("ref") or meta["note_id"]
    base = dict(
        ref=ref, blocks=blocks, message=args.message,
        author=_author(rt, args.author),
    )
    if args.propose:
        return await rt.rpc.call(RPC_PROPOSAL_CREATE, base, rt.new_request_id())
    if meta.get("base_commit_id") is None and meta.get("ref"):
        method = "note.append"
    else:
        method = "note.patch"
        base["base_commit_id"] = meta.get("base_commit_id")
    res = await rt.rpc.call(method, base, rt.new_request_id())
    pushed = res.get("note") or dict()
    update_pull_meta(
        src_dir,
        note_id=pushed.get("note_id") or meta["note_id"],
        commit_id=res.get("commit_id"),
        blocks=blocks,
    )
    return res


async def handle_note_log(args, rt) -> dict:
    return await rt.rpc.call(
        "note.history", dict(ref=args.ref, limit=args.limit)
    )


async def handle_note_diff(args, rt) -> dict:
    params: dict = dict(ref=args.ref)
    if args.from_commit:
        params["from_commit_id"] = args.from_commit
    if args.to_commit:
        params["to_commit_id"] = args.to_commit
    return await rt.rpc.call("note.diff", params)


async def handle_note_revert(args, rt) -> dict:
    params: dict = dict(
        ref=args.ref, commit_id=args.commit_id, author=_author(rt, args.author)
    )
    if args.message:
        params["message"] = args.message
    return await rt.rpc.call("note.revert", params, rt.new_request_id())
