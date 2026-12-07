import json

import httpx
import pytest

from pocket_cloud import cli
from pocket_cloud.cli_notes_collab import read_push_dir, write_pull_dir
from pocket_cloud.cli_profile import (
    active_profile,
    connect_profile,
    switch_profile,
)
from pocket_cloud.cli_skill import install_skill, load_skill_text
from pocket_cloud.errors import CliError, RpcError
from pocket_cloud.mcp_server import handle_mcp_request, list_mcp_tools
from pocket_cloud.notes_blocks import markdown_to_blocks, normalize_block
from pocket_cloud.notes_views import (
    extract_search_text,
    render_outline,
    render_read_markdown,
)
from pocket_cloud.notes_diff import (
    apply_patch_ops,
    diff_blocks,
    resolve_comment_anchor,
)
from pocket_cloud.notes_dsl import (
    AGENT_GUIDE_MARKDOWN,
    compile_whiteboard_dsl,
    validate_html_canvas,
)


def test_markdown_blocks_roundtrip_and_progressive_views():
    md = (
        "<!-- blk:blk_h1 -->\n"
        "# System Overview\n\n"
        "<!-- blk:blk_p1 -->\n"
        "Latency dropped to 32ms.\n\n"
        "<!-- blk:blk_m1 -->\n"
        "$$\nE = mc^2\n$$\n\n"
        "<!-- blk:blk_c1 -->\n"
        "```html:canvas\n"
        "<div><h1>KPI</h1></div>\n"
        "```\n"
    )
    blocks = markdown_to_blocks(md)
    assert [b["id"] for b in blocks] == [
        "blk_h1",
        "blk_p1",
        "blk_m1",
        "blk_c1",
    ]
    assert [b["kind"] for b in blocks] == [
        "heading",
        "paragraph",
        "math",
        "html_canvas",
    ]
    note = dict(
        note_id="doc_demo",
        kind="doc",
        title="System Overview",
        head_commit_id="cmt_1",
        write_policy="review",
        tags=["perf"],
    )
    outline = render_outline(note, blocks)
    assert outline["block_count"] == 4
    assert outline["blocks"][3]["kind"] == "html_canvas"

    read_md = render_read_markdown(note, blocks)
    assert "<!-- blk:blk_c1 -->" in read_md
    assert "<div><h1>KPI</h1></div>" not in read_md
    assert "[html_canvas blk_c1:" in read_md

    search = extract_search_text(note, blocks)
    assert "Latency dropped to 32ms." in search
    assert "<div>" not in search


def test_patch_ops_section_diff_and_anchor_survival():
    blocks = markdown_to_blocks(
        "<!-- blk:h1 -->\n# Intro\n\n"
        "<!-- blk:p1 -->\nFirst line.\n\n"
        "<!-- blk:h2 -->\n# Bench\n\n"
        "<!-- blk:p2 -->\nOld P99 180ms.\n"
    )
    updated = apply_patch_ops(
        blocks,
        [
            dict(
                op="replace",
                block_id="blk_missing" if False else "p2",
                block=dict(kind="paragraph", text="New P99 32ms."),
            ),
            dict(
                op="append",
                section="Intro",
                block=dict(id="p1b", kind="paragraph", text="Added note."),
            ),
        ],
    )
    assert [b["id"] for b in updated] == ["h1", "p1", "p1b", "h2", "p2"]
    changes = diff_blocks(blocks, updated)
    ops = {c["block_id"]: c["op"] for c in changes}
    assert ops["p1b"] == "added"
    assert ops["p2"] == "modified"

    cmt = dict(
        anchor_kind="range",
        block_id="p2",
        commit_id="cmt_0",
        quote_exact="Old P99 180ms.",
    )
    res = resolve_comment_anchor(cmt, updated)
    assert res["state"] == "block_changed"
    orphan = resolve_comment_anchor(
        dict(
            anchor_kind="range",
            block_id="gone",
            commit_id="cmt_0",
            quote_exact="missing quote",
        ),
        updated,
    )
    assert orphan["state"] == "orphaned"


def test_whiteboard_dsl_and_html_validation():
    scene_json = compile_whiteboard_dsl(
        dict(
            title="Sync Flow",
            direction="LR",
            nodes=[
                dict(id="cal", label="Pocket Calendar", tone="default"),
                dict(id="cloud", label="Pocket Cloud", tone="accent"),
                dict(id="notes", label="Pocket Notes", tone="ok"),
            ],
            edges=[
                dict(from_="cal", to="cloud"),
                {"from": "cal", "to": "cloud", "label": "RPC"},
                {"from": "cloud", "to": "notes", "label": "WS"},
            ],
        )
    )
    scene = json.loads(scene_json)
    assert scene["type"] == "pocket-whiteboard"
    nodes = [el for el in scene["elements"] if el["type"] == "rectangle"]
    arrows = [el for el in scene["elements"] if el["type"] == "arrow"]
    assert len(nodes) == 3
    assert len(arrows) == 2
    assert nodes[0]["x"] < nodes[1]["x"] < nodes[2]["x"]

    assert validate_html_canvas("<section>OK</section>") == []
    with pytest.raises(RpcError):
        validate_html_canvas("   ")
    assert "/v1/agent/context/today" in AGENT_GUIDE_MARKDOWN


def test_cli_profile_connect_switch_and_skill_install(tmp_path):
    cfg = tmp_path / "pocket.json"
    env = dict(POCKET_CONFIG=str(cfg), HOME=str(tmp_path))
    connected = connect_profile(
        env,
        namespace="work",
        base_url="https://pocket.example.com/",
        token="pck_secret",
        author="@work-agent",
    )
    assert connected["namespace"] == "work"
    assert connected["base_url"] == "https://pocket.example.com"
    assert active_profile(env)["author"] == "@work-agent"

    connect_profile(
        env,
        namespace="personal",
        base_url="https://pocket.example.com",
    )
    switched = switch_profile(env, "work")
    assert switched["active"] == "work"

    target = cli.build_target(env)
    assert target.namespace == "work"
    assert target.base_url == "https://pocket.example.com"
    assert target.token == "pck_secret"

    skill_text = load_skill_text()
    assert "pocket connect" in skill_text
    installed = install_skill("codex", home_dir=tmp_path)
    assert installed["installed"] is True
    assert (tmp_path / ".codex/skills/pocket/SKILL.md").is_file()

    with pytest.raises(CliError):
        switch_profile(env, "nonexistent")


def test_pull_and_push_anchored_directory(tmp_path):
    payload = dict(
        note=dict(
            note_id="doc_abc",
            title="Architecture",
            head_commit_id="cmt_99",
            write_policy="direct",
        ),
        blocks=[
            dict(
                id="blk_1", kind="heading", text="Overview", props=dict(level=1)
            ),
            dict(
                id="blk_2",
                kind="html_canvas",
                width="wide",
                summary="KPI card",
                props=dict(title="KPI"),
                content="<div>v1</div>",
            ),
        ],
    )
    out = tmp_path / "draft"
    info = write_pull_dir(out, payload)
    assert (out / "index.md").is_file()
    assert (out / "canvases/blk_2.html").read_text() == "<div>v1</div>"
    assert info["base_commit_id"] == "cmt_99"

    (out / "canvases/blk_2.html").write_text("<div>v2</div>", encoding="utf-8")
    meta, restored = read_push_dir(out)
    assert meta["note_id"] == "doc_abc"
    by_id = {b["id"]: b for b in restored}
    assert by_id["blk_2"]["kind"] == "html_canvas"
    assert by_id["blk_2"]["content"] == "<div>v2</div>"


@pytest.mark.asyncio
async def test_cli_connect_and_note_append_mock_http(tmp_path):
    calls: list[tuple[str, dict, dict]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        calls.append((request.url.path, dict(request.headers), body))
        return httpx.Response(
            200,
            json=dict(
                data=dict(
                    note=dict(
                        note_id="rec_20261206", title="2026-12-06 Record"
                    ),
                    commit_id="cmt_1234",
                    appended_ids=["blk_01"],
                )
            ),
        )

    env = dict(POCKET_CONFIG=str(tmp_path / "cfg.json"), HOME=str(tmp_path))
    await cli.run(
        [
            "connect",
            "alpha",
            "--url",
            "https://pocket.example.com",
            "--author",
            "@research",
        ],
        env,
    )
    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        res = await cli.run(
            ["note", "append", "today", "Logged insight", "-m", "Add insight"],
            env,
            client=client,
        )
    assert res["commit_id"] == "cmt_1234"
    path, headers, body = calls[0]
    assert path == "/v1/rpc/note.append"
    assert headers["x-pocket-namespace"] == "alpha"
    assert body["params"]["author"] == "@research"
    assert body["params"]["message"] == "Add insight"
    assert body["source"] == "agent"


@pytest.mark.asyncio
async def test_mcp_server_initialize_list_and_call():
    assert len(list_mcp_tools()) >= 8
    seen: list[tuple[str, dict, str | None]] = []

    class FakeRpc:
        async def call(self, method, params, request_id=None):
            seen.append((method, params, request_id))
            return dict(ok=True, method=method)

    init_res = await handle_mcp_request(
        FakeRpc(), dict(jsonrpc="2.0", id=1, method="initialize")
    )
    assert init_res["result"]["serverInfo"]["name"] == "pocket-mcp"
    assert (
        await handle_mcp_request(
            FakeRpc(), dict(jsonrpc="2.0", method="notifications/cancelled")
        )
        is None
    )
    ping_res = await handle_mcp_request(
        FakeRpc(), dict(jsonrpc="2.0", id=9, method="ping")
    )
    assert ping_res["result"] == dict()
    bad_req = await handle_mcp_request(FakeRpc(), [1, 2, 3])
    assert bad_req["error"]["code"] == -32600

    call_res = await handle_mcp_request(
        FakeRpc(),
        dict(
            jsonrpc="2.0",
            id=2,
            method="tools/call",
            params=dict(
                name="pocket_note_append",
                arguments=dict(ref="today", markdown="From MCP"),
            ),
        ),
    )
    assert call_res["result"]["isError"] is False
    assert seen[0][0] == "note.append"
    assert seen[0][1]["author"] == "@mcp-agent"
    assert seen[0][2].startswith("mcp_")

    with pytest.raises(RpcError):
        normalize_block(dict(id="../../evil", kind="paragraph", text="x"))
    canvas_diff = diff_blocks(
        [dict(id="c1", kind="html_canvas", content="<div>v1</div>")],
        [dict(id="c1", kind="html_canvas", content="<div>v2</div>")],
    )
    assert len(canvas_diff) == 1 and canvas_diff[0]["op"] == "modified"
