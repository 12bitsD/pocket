import json

from .cli_notes_sync import (
    read_push_dir,
    read_text_file,
    update_pull_meta,
    write_pull_dir,
)
from .cli_profile import active_profile
from .errors import CliError

__all__ = [
    "_author",
    "_load_json_or_yaml",
    "add_collab_note_parsers",
    "read_push_dir",
    "read_text_file",
    "update_pull_meta",
    "write_pull_dir",
]


def _author(rt, explicit: str | None = None) -> str:
    if explicit:
        return explicit
    return active_profile(rt.env).get("author", "me")


def _load_json_or_yaml(path_str: str, *, allow_list: bool = False):
    raw = read_text_file(path_str)
    try:
        loaded = json.loads(raw)
    except ValueError:
        try:
            import yaml
        except ImportError as exc:
            raise CliError(
                f"YAML input requires PyYAML (or pass JSON) for {path_str}"
            ) from exc
        try:
            loaded = yaml.safe_load(raw)
        except yaml.YAMLError as exc:
            raise CliError(f"Invalid YAML in {path_str}: {exc}") from exc
    if allow_list and isinstance(loaded, list):
        return loaded
    if not isinstance(loaded, dict):
        raise CliError(f"Expected JSON/YAML object in {path_str}")
    return loaded


def add_collab_note_parsers(note_sub, json_parent) -> None:
    prop = note_sub.add_parser("proposal").add_subparsers(
        dest="sub_action", required=True
    )
    pl = prop.add_parser("list", parents=[json_parent])
    pl.add_argument("ref")
    pl.add_argument("--status", default=None)
    pl.set_defaults(handler=handle_proposal_list)

    pm = prop.add_parser("merge", parents=[json_parent])
    pm.add_argument("proposal_id")
    pm.set_defaults(handler=handle_proposal_merge)

    pd = prop.add_parser("discard", parents=[json_parent])
    pd.add_argument("proposal_id")
    pd.set_defaults(handler=handle_proposal_discard)

    cmt = note_sub.add_parser("comment").add_subparsers(
        dest="sub_action", required=True
    )
    cl = cmt.add_parser("list", parents=[json_parent])
    cl.add_argument("ref", nargs="?", default=None)
    cl.add_argument("--mention", default=None)
    cl.add_argument("--unresolved", action="store_true")
    cl.set_defaults(handler=handle_comment_list)

    ca = cmt.add_parser("add", parents=[json_parent])
    ca.add_argument("ref")
    ca.add_argument("body")
    ca.add_argument("--block", dest="block_id", default=None)
    ca.add_argument("--quote", default="")
    ca.add_argument("--author", default=None)
    ca.set_defaults(handler=handle_comment_add)

    cr = cmt.add_parser("reply", parents=[json_parent])
    cr.add_argument("comment_id")
    cr.add_argument("body")
    cr.add_argument("--propose", dest="propose_file", default=None)
    cr.add_argument("--author", default=None)
    cr.set_defaults(handler=handle_comment_reply)

    crs = cmt.add_parser("resolve", parents=[json_parent])
    crs.add_argument("comment_id")
    crs.add_argument("--merge-proposal", dest="merge_proposal_id", default=None)
    crs.set_defaults(handler=handle_comment_resolve)

    lk = note_sub.add_parser("link", parents=[json_parent])
    lk.add_argument("src_kind")
    lk.add_argument("src_id")
    lk.add_argument("dst_kind")
    lk.add_argument("dst_id")
    lk.add_argument("--relation", default="related")
    lk.set_defaults(handler=handle_note_link)


async def handle_proposal_list(args, rt) -> dict:
    params = dict(ref=args.ref)
    if args.status:
        params["status"] = args.status
    return await rt.rpc.call("proposal.list", params)


async def handle_proposal_merge(args, rt) -> dict:
    return await rt.rpc.call(
        "proposal.merge",
        dict(proposal_id=args.proposal_id, author=_author(rt)),
        rt.new_request_id(),
    )


async def handle_proposal_discard(args, rt) -> dict:
    return await rt.rpc.call(
        "proposal.discard",
        dict(proposal_id=args.proposal_id, author=_author(rt)),
        rt.new_request_id(),
    )


async def handle_comment_list(args, rt) -> dict:
    params: dict = dict()
    if args.ref:
        params["ref"] = args.ref
    if args.mention:
        params["mention"] = args.mention
    if args.unresolved:
        params["status"] = "open"
    return await rt.rpc.call("comment.list", params)


async def handle_comment_add(args, rt) -> dict:
    anchor = "doc"
    if args.quote:
        anchor = "range"
    elif args.block_id:
        anchor = "block"
    params = dict(
        ref=args.ref,
        body=args.body,
        anchor_kind=anchor,
        block_id=args.block_id,
        quote_exact=args.quote,
        author=_author(rt, args.author),
    )
    return await rt.rpc.call("comment.add", params, rt.new_request_id())


async def handle_comment_reply(args, rt) -> dict:
    params: dict = dict(
        comment_id=args.comment_id,
        body=args.body,
        author=_author(rt, args.author),
    )
    if args.propose_file:
        loaded = _load_json_or_yaml(args.propose_file, allow_list=True)
        params["proposal"] = (
            dict(ops=loaded) if isinstance(loaded, list) else loaded
        )
    return await rt.rpc.call("comment.reply", params, rt.new_request_id())


async def handle_comment_resolve(args, rt) -> dict:
    params = dict(
        comment_id=args.comment_id, status="resolved", author=_author(rt)
    )
    if args.merge_proposal_id:
        params["merge_proposal_id"] = args.merge_proposal_id
    return await rt.rpc.call("comment.resolve", params, rt.new_request_id())


async def handle_note_link(args, rt) -> dict:
    params = dict(
        src_kind=args.src_kind,
        src_id=args.src_id,
        dst_kind=args.dst_kind,
        dst_id=args.dst_id,
        relation=args.relation,
    )
    return await rt.rpc.call("note.link", params, rt.new_request_id())
