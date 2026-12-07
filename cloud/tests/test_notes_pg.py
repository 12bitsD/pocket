from types import MappingProxyType
from uuid import uuid4

NS_HEADERS = MappingProxyType({"X-Pocket-Namespace": "notes-e2e"})


async def _rpc(client, method: str, params: dict, *, write: bool = False):
    body: dict = dict(params=params)
    if write:
        body["request_id"] = f"req_{uuid4().hex}"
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
    prop_id = reply.json()["data"]["proposal"]["proposal_id"]
    resolved = await _rpc(
        client,
        "comment.resolve",
        dict(comment_id=cmt_id, merge_proposal_id=prop_id),
        write=True,
    )
    assert resolved.json()["data"]["merged"]["status"] == "merged"

    hist = await _rpc(client, "note.history", dict(ref=doc_id))
    assert len(hist.json()["data"]["commits"]) == 2
