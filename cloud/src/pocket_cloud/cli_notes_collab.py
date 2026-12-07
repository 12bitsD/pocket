import json
from pathlib import Path

from .cli_profile import active_profile
from .errors import CliError
from .notes_blocks import BLOB_BLOCK_KINDS, markdown_to_blocks
from .notes_views import render_read_markdown

META_FILE = ".pocket-note.json"


def _author(rt, explicit: str | None = None) -> str:
    if explicit:
        return explicit
    return active_profile(rt.env).get("author", "me")


def _load_json_or_yaml(path_str: str) -> dict:
    raw = Path(path_str).read_text(encoding="utf-8")
    try:
        return json.loads(raw)
    except ValueError:
        import yaml

        loaded = yaml.safe_load(raw)
        if not isinstance(loaded, dict):
            raise CliError(f"Expected object in {path_str}")
        return loaded


def _write_blob_assets(out_dir: Path, blocks: list[dict]) -> list[str]:
    exported: list[str] = []
    for blk in blocks:
        if "content" not in blk:
            continue
        kind = blk["kind"]
        if kind == "html_canvas":
            target = out_dir / "canvases" / f"{blk['id']}.html"
        elif kind == "whiteboard":
            target = out_dir / "boards" / f"{blk['id']}.board.json"
        else:
            continue
        target.parent.mkdir(exist_ok=True)
        target.write_text(blk["content"], encoding="utf-8")
        exported.append(str(target))
    return exported


def write_pull_dir(out_dir: Path, payload: dict) -> dict:
    note = payload["note"]
    blocks = payload.get("blocks", [])
    out_dir.mkdir(parents=True, exist_ok=True)
    exported = _write_blob_assets(out_dir, blocks)
    index_path = out_dir / "index.md"
    index_path.write_text(
        render_read_markdown(note, blocks, with_anchors=True),
        encoding="utf-8",
    )
    meta = dict(
        note_id=note["note_id"],
        title=note["title"],
        base_commit_id=note.get("head_commit_id"),
        blocks_meta={
            b["id"]: {
                "kind": b["kind"],
                "width": b.get("width", "body"),
                "caption": b.get("caption", ""),
                "summary": b.get("summary", ""),
                "props": b.get("props", {}),
            }
            for b in blocks
            if b["kind"] in BLOB_BLOCK_KINDS
        },
    )
    (out_dir / META_FILE).write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return dict(
        note_id=note["note_id"],
        base_commit_id=note.get("head_commit_id"),
        dir=str(out_dir),
        index=str(index_path),
        assets=exported,
    )


def _restore_pulled_block(blk: dict, bmeta: dict, src_dir: Path) -> dict:
    bid = blk["id"]
    if bid not in bmeta:
        return blk
    saved = bmeta[bid]
    kind = saved["kind"]
    merged = dict(
        id=bid,
        kind=kind,
        width=saved.get("width", "wide"),
        caption=saved.get("caption", ""),
        summary=saved.get("summary", ""),
        props=dict(saved.get("props", {})),
    )
    asset_path = (
        src_dir / "canvases" / f"{bid}.html"
        if kind == "html_canvas"
        else src_dir / "boards" / f"{bid}.board.json"
    )
    if kind in ("html_canvas", "whiteboard") and asset_path.is_file():
        merged["content"] = asset_path.read_text(encoding="utf-8")
    return merged


def read_push_dir(src_dir: Path) -> tuple[dict, list[dict]]:
    meta_path = src_dir / META_FILE
    index_path = src_dir / "index.md"
    if not meta_path.is_file() or not index_path.is_file():
        raise CliError(f"Not a pulled pocket note directory: {src_dir}")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    lines = index_path.read_text(encoding="utf-8").splitlines()
    if lines and lines[0].startswith("# "):
        lines = lines[1:]
    if lines and lines[0].startswith("<!-- note_id:"):
        lines = lines[1:]
    blocks = markdown_to_blocks("\n".join(lines))
    bmeta = meta.get("blocks_meta", dict())
    restored = [_restore_pulled_block(blk, bmeta, src_dir) for blk in blocks]
    return meta, restored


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
        dict(proposal_id=args.proposal_id),
        rt.new_request_id(),
    )


async def handle_proposal_discard(args, rt) -> dict:
    return await rt.rpc.call(
        "proposal.discard",
        dict(proposal_id=args.proposal_id),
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
        params["proposal"] = _load_json_or_yaml(args.propose_file)
    return await rt.rpc.call("comment.reply", params, rt.new_request_id())


async def handle_comment_resolve(args, rt) -> dict:
    params = dict(comment_id=args.comment_id, status="resolved")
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
