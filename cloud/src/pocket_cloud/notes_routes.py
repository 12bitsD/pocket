from .notes_assets import transcribe_asset, upload_asset
from .notes_comments import (
    add_comment,
    list_comments,
    reply_comment,
    resolve_comment,
)
from .notes_git_svc import (
    diff_note_commits,
    list_note_history,
    revert_note,
)
from .notes_links_svc import (
    delete_note_acl,
    get_today_context,
    link_entities,
    list_entity_links,
    list_note_acl,
    set_note_acl,
    unlink_entities,
)
from .notes_proposals import (
    create_proposal,
    discard_proposal,
    list_proposals,
    merge_proposal,
)
from .notes_read_svc import get_note, list_notes
from .notes_svc import (
    append_note,
    create_note,
    delete_note,
    patch_note,
    update_note_meta,
)
from .notes_workspace import get_note_workspace


def build_notes_routes(route_fn) -> dict:
    return {
        "note.workspace": route_fn(
            get_note_workspace, tx="read", scope="note.read"
        ),
        "context.today": route_fn(
            get_today_context, tx="read", scope="note.read"
        ),
        "note.list": route_fn(list_notes, tx="read", scope="note.read"),
        "note.get": route_fn(get_note, tx="read", scope="note.read"),
        "note.create": route_fn(create_note, scope="note.write"),
        "note.append": route_fn(append_note, scope="note.write"),
        "note.patch": route_fn(patch_note, scope="note.write"),
        "note.update_meta": route_fn(update_note_meta, scope="note.write"),
        "note.delete": route_fn(delete_note, scope="note.write"),
        "note.history": route_fn(
            list_note_history, tx="read", scope="note.read"
        ),
        "note.diff": route_fn(diff_note_commits, tx="read", scope="note.read"),
        "note.revert": route_fn(revert_note, scope="note.write"),
        "note.acl.set": route_fn(set_note_acl, admin=True),
        "note.acl.delete": route_fn(delete_note_acl, admin=True),
        "note.acl.list": route_fn(list_note_acl, tx="read", admin=True),
        "note.link": route_fn(link_entities, scope="note.write"),
        "note.unlink": route_fn(unlink_entities, scope="note.write"),
        "note.links": route_fn(
            list_entity_links, tx="read", scope="note.read"
        ),
        "proposal.list": route_fn(
            list_proposals, tx="read", scope="note.read"
        ),
        "proposal.create": route_fn(create_proposal, scope="note.propose"),
        "proposal.merge": route_fn(merge_proposal, admin=True),
        "proposal.discard": route_fn(discard_proposal, admin=True),
        "comment.list": route_fn(list_comments, tx="read", scope="note.read"),
        "comment.add": route_fn(add_comment, scope="note.comment"),
        "comment.reply": route_fn(reply_comment, scope="note.comment"),
        "comment.resolve": route_fn(resolve_comment, scope="note.comment"),
        "asset.upload": route_fn(upload_asset, scope="asset.write"),
        "asset.transcribe": route_fn(transcribe_asset, scope="asset.write"),
    }
