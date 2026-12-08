from base64 import b64encode
from types import MappingProxyType
from uuid import uuid4

NS_HEADERS = MappingProxyType({"X-Pocket-Namespace": "notes-e2e"})


async def _rpc(
    client,
    method: str,
    params: dict,
    *,
    write: bool = False,
    source: str | None = None,
):
    body: dict = dict(params=params)
    if write:
        body["request_id"] = f"req_{uuid4().hex}"
    if source is not None:
        body["source"] = source
    return await client.post(
        f"/v1/rpc/{method}", json=body, headers=dict(NS_HEADERS)
    )


async def test_notes_http_record_and_locked_hint(client):
    guide = await client.get("/v1/agent/guide")
    assert guide.status_code == 200
    assert "/v1/notes/{ref}/append" in guide.text

    r_app = await client.post(
        "/v1/notes/today/append",
        content="Morning record: benchmark ready.",
        headers={
            **NS_HEADERS,
            "Content-Type": "text/markdown",
            "X-Pocket-Author": "@work-agent",
            "X-Pocket-Message": "Log morning record",
        },
    )
    assert r_app.status_code == 200
    rec_id = r_app.json()["data"]["note"]["note_id"]

    r_md = await client.get(
        "/v1/notes/today?view=read",
        headers={**NS_HEADERS, "Accept": "text/markdown"},
    )
    assert r_md.status_code == 200
    assert "Morning record: benchmark ready." in r_md.text

    ctx = await client.get("/v1/agent/context/today", headers=dict(NS_HEADERS))
    assert ctx.status_code == 200
    assert ctx.json()["data"]["record_outline"]["note_id"] == rec_id


async def _create_review_doc(client) -> str:
    created = await _rpc(
        client,
        "note.create",
        dict(
            title="Q4 Plan",
            slug="work/q4-plan",
            write_policy="review",
            markdown="# Goals\n\nShip Pocket Notes.\n",
        ),
        write=True,
    )
    assert created.status_code == 200
    return created.json()["data"]["note"]["note_id"]


async def test_notes_comments_proposals_and_history(client):
    doc_id = await _create_review_doc(client)
    locked = await client.post(
        "/v1/notes/work/q4-plan/append",
        json=dict(markdown="Direct edit"),
        headers={**NS_HEADERS, "X-Pocket-Author": "@work-agent"},
    )
    assert locked.status_code == 403
    assert locked.json()["error"]["code"] == "DOC_LOCKED"
    assert "proposals" in locked.json()["error"]["hint"]

    cmt = await client.post(
        "/v1/notes/work/q4-plan/comments",
        json=dict(anchor_kind="doc", body="@work-agent add KPI canvas"),
        headers=dict(NS_HEADERS),
    )
    cmt_id = cmt.json()["data"]["comment"]["comment_id"]
    canvas_block = dict(
        kind="html_canvas",
        width="wide",
        summary="Q4 KPI",
        content="<div>99.9%</div>",
        props=dict(title="KPI"),
    )
    reply = await client.post(
        f"/v1/comments/{cmt_id}/reply",
        json=dict(
            body="Attached KPI canvas",
            proposal=dict(
                message="Add KPI canvas",
                ops=[dict(op="append", block=canvas_block)],
            ),
        ),
        headers={**NS_HEADERS, "X-Pocket-Author": "@work-agent"},
    )
    prop = reply.json()["data"]["proposal"]
    assert prop["author"] == "@work-agent"
    await _assert_agent_guardrails(
        client, doc_id=doc_id, cmt_id=cmt_id, prop_id=prop["proposal_id"]
    )
    resolved = await _rpc(
        client,
        "comment.resolve",
        dict(comment_id=cmt_id, merge_proposal_id=prop["proposal_id"]),
        write=True,
    )
    assert resolved.json()["data"]["merged"]["status"] == "merged"
    hist = await _rpc(client, "note.history", dict(ref=doc_id))
    assert len(hist.json()["data"]["commits"]) == 2


async def _assert_agent_guardrails(
    client, *, doc_id: str, cmt_id: str, prop_id: str
) -> None:
    r1 = await _rpc(
        client,
        "comment.resolve",
        dict(comment_id=cmt_id, merge_proposal_id=prop_id),
        write=True,
        source="agent",
    )
    assert r1.status_code == 403
    r2 = await _rpc(
        client,
        "note.update_meta",
        dict(ref=doc_id, write_policy="direct"),
        write=True,
        source="agent",
    )
    assert r2.status_code == 403
    r3 = await _rpc(
        client,
        "note.revert",
        dict(ref=doc_id, commit_id="cmt_nonexistent"),
        write=True,
    )
    assert r3.status_code == 404
    r4 = await _rpc(
        client,
        "note.acl.set",
        dict(agent_id="@work-agent", scope_kind="all", permission="write"),
        write=True,
        source="agent",
    )
    assert r4.status_code == 403
    r5 = await _rpc(
        client,
        "comment.resolve",
        dict(
            comment_id=cmt_id,
            merge_proposal_id=prop_id,
            author="@work-agent",
        ),
        write=True,
    )
    assert r5.status_code == 403


async def test_notes_assets_download_and_locked_merge(client):
    uploaded = await _rpc(
        client,
        "asset.upload",
        dict(
            kind="file",
            mime_type="text/html",
            filename="../evil.html",
            data_base64=b64encode(b"<script>alert(1)</script>").decode("ascii"),
        ),
        write=True,
    )
    assert uploaded.status_code == 200
    aid = uploaded.json()["data"]["asset_id"]
    dl = await client.get(f"/v1/assets/{aid}", headers=dict(NS_HEADERS))
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("application/octet-stream")
    assert dl.headers["x-content-type-options"] == "nosniff"

    created = await _rpc(
        client,
        "note.create",
        dict(title="Locked Spec", write_policy="locked", markdown="Frozen."),
        write=True,
    )
    doc_id = created.json()["data"]["note"]["note_id"]
    prop = await _rpc(
        client,
        "proposal.create",
        dict(
            ref=doc_id,
            ops=[dict(op="append", block=dict(kind="paragraph", text="Extra"))],
            author="@work-agent",
        ),
        write=True,
    )
    pid = prop.json()["data"]["proposal"]["proposal_id"]
    blocked = await _rpc(
        client, "proposal.merge", dict(proposal_id=pid), write=True
    )
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "DOC_LOCKED"


async def test_note_workspace_returns_single_snapshot(client):
    created = await _rpc(
        client,
        "note.create",
        dict(
            title="Review Paper",
            collection="研究",
            markdown="First insight paragraph.",
        ),
        write=True,
    )
    doc_id = created.json()["data"]["note"]["note_id"]
    await _rpc(
        client,
        "proposal.create",
        dict(
            ref=doc_id,
            ops=[dict(op="append", block=dict(kind="paragraph", text="More"))],
            author="@work-agent",
        ),
        write=True,
    )
    await _rpc(
        client,
        "comment.add",
        dict(ref=doc_id, body="Looks good"),
        write=True,
    )
    res = await _rpc(client, "note.workspace", dict(active_ref=doc_id))
    assert res.status_code == 200
    data = res.json()["data"]
    assert len(data["notes"]) == 1
    assert data["notes"][0]["block_count"] == 1
    assert "First insight" in data["notes"][0]["excerpt"]
    assert data["active_note"]["blocks"][0]["text"] == (
        "First insight paragraph."
    )
    assert len(data["proposals"]) == 1
    assert "diff" in data["proposals"][0]
    assert len(data["comments"]) == 1
