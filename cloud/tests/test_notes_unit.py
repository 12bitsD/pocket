import base64
import json
from pathlib import Path
import runpy

import httpx
import pytest

from pocket_cloud import cli, cli_notes_sync
from pocket_cloud.app import create_app
from pocket_cloud.config import Settings
from pocket_cloud.cli_notes_sync import read_push_dir, write_pull_dir
from pocket_cloud.cli_profile import (
    active_profile,
    connect_profile,
    switch_profile,
)
from pocket_cloud.cli_skill import install_skill, load_skill_text
from pocket_cloud.errors import CliError, RpcError
from pocket_cloud.mcp_server import handle_mcp_request, list_mcp_tools
from pocket_cloud.notes_auth import (
    PERM_CAPABILITIES,
    normalize_agent_id,
    parse_limit,
)
from pocket_cloud.notes_blocks import (
    SLUG_RE,
    markdown_to_blocks,
    normalize_block,
)
from pocket_cloud.notes_views import (
    extract_search_text,
    render_outline,
    render_read_markdown,
)
from pocket_cloud.notes_diff import (
    apply_patch_ops,
    diff_blocks,
    resolve_comment_anchor,
    word_diff_spans,
)
from pocket_cloud.notes_dsl import (
    AGENT_GUIDE_MARKDOWN,
    compile_whiteboard_dsl,
    validate_html_canvas,
)
from pocket_cloud.notes_http import (
    _format_context_markdown,
    _prefers_markdown,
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

    with pytest.raises(RpcError):
        compile_whiteboard_dsl(
            dict(
                nodes=[dict(id="a", label="A")],
                edges=[{"from": "a", "to": "missing"}],
            )
        )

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


def test_audit_1000_backend_security_and_diff():
    with pytest.raises(RpcError):
        normalize_block(
            dict(id="c1", kind="html_canvas", content="x" * (600 * 1024))
        )
    assert not SLUG_RE.fullmatch("a//b")
    assert SLUG_RE.fullmatch("arch/pocket-notes")

    blks = markdown_to_blocks(
        "#### H4 Title\n\n> [!TIP] Helpful\n\n$$a^2 + b^2$$\n\n```py\nunclosed"
    )
    assert blks[0]["kind"] == "heading" and blks[0]["props"]["level"] == 4
    assert blks[1]["kind"] == "callout" and blks[1]["props"]["tone"] == "tip"
    assert blks[2]["kind"] == "math" and blks[2]["text"] == "a^2 + b^2"
    assert blks[3]["kind"] == "paragraph"

    assert normalize_agent_id("Work-Agent") == "@work-agent"
    assert "append" not in PERM_CAPABILITIES["propose"]
    with pytest.raises(RpcError):
        parse_limit(True)

    spans = word_diff_spans("论文排版系统", "论文阅读系统")
    assert any(s["op"] == "del" and "排" in s["text"] for s in spans)
    assert any(s["op"] == "add" and "阅" in s["text"] for s in spans)

    old_b = [
        dict(id="b1", kind="paragraph", text="1"),
        dict(id="b2", kind="paragraph", text="2"),
        dict(id="b3", kind="paragraph", text="3"),
    ]
    moved_b = [old_b[2], old_b[0], old_b[1]]
    moves = [c for c in diff_blocks(old_b, moved_b) if c["op"] == "moved"]
    assert len(moves) == 1 and moves[0]["block_id"] == "b3"


def test_audit_1000_http_mcp_and_cli_sync(tmp_path):
    replaced = apply_patch_ops(
        [dict(id="h1", kind="html_canvas", props=dict(blob_hash="sha256:abc"))],
        [
            dict(
                op="replace",
                block_id="h1",
                block=dict(kind="html_canvas", summary="updated"),
            )
        ],
    )
    assert replaced[0]["props"]["blob_hash"] == "sha256:abc"

    class _FakeReq:
        def __init__(self, accept: str):
            self.headers = {"accept": accept}

    assert _prefers_markdown(
        _FakeReq("text/markdown;q=0.9, application/json;q=0.5")
    )
    assert not _prefers_markdown(
        _FakeReq("application/json, text/plain;q=0.5")
    )

    parsed = cli.parse_cli_args(
        ["note", "read", "today", "--block", "blk_1", "--namespace", "work"]
    )
    assert parsed.namespace == "work"
    assert parsed.block_id == "blk_1"

    pull_dir = tmp_path / "draft"
    pull_dir.mkdir()
    (pull_dir / ".pocket-note.json").write_text(
        json.dumps(dict(note_id="doc_1", ref="doc_1", blocks_meta={})),
        encoding="utf-8",
    )
    (pull_dir / "index.md").write_text("# Real H1\n\nBody\n", encoding="utf-8")
    _, restored = cli_notes_sync.read_push_dir(pull_dir)
    assert restored[0]["kind"] == "heading" and restored[0]["text"] == "Real H1"
    assert len(list_mcp_tools()) == 12


def test_l2_critic_regressions():
    tools = {t["name"]: t for t in list_mcp_tools()}
    append_widths = tools["pocket_note_append"]["inputSchema"]["properties"][
        "width"
    ]["enum"]
    assert append_widths == ["body", "outset", "wide"]
    ctx_md = _format_context_markdown(
        dict(date="2026-12-07", events=[], todos=[], record_outline=None)
    )
    assert "## Daily Record (0 blocks)" in ctx_md
    disambig = resolve_comment_anchor(
        dict(
            anchor_kind="range",
            block_id="old",
            quote_exact="latency",
            quote_prefix="P99 ",
            quote_suffix=" fell",
        ),
        [
            dict(id="b1", kind="paragraph", text="P50 latency rose"),
            dict(id="b2", kind="paragraph", text="P99 latency fell"),
        ],
    )
    assert disambig["state"] == "relocated" and disambig["block_id"] == "b2"


def _web_test_settings(notes_web_dir: str = "") -> Settings:
    return Settings(
        database_url="postgresql://unused",
        bootstrap_key="test-bootstrap",
        secret_key=base64.b64encode(bytes(range(32))).decode(),
        public_url="https://t",
        scheduler_enabled=False,
        notes_web_dir=notes_web_dir,
    )


async def test_notes_web_mount_and_config_resolution(tmp_path):
    default_dir = cli.resolve_notes_web_dir({})
    assert default_dir.endswith("/web/notes")
    blank = cli.resolve_notes_web_dir({"POCKET_NOTES_WEB_DIR": ""})
    assert blank == default_dir
    assert cli.resolve_notes_web_dir({"POCKET_NOTES_WEB_DIR": "off"}) == ""
    custom = cli.resolve_notes_web_dir({"POCKET_NOTES_WEB_DIR": " /srv/n "})
    assert custom == "/srv/n"

    bare_app = create_app(_web_test_settings())
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=bare_app), base_url="https://t"
    ) as client:
        assert (await client.get("/notes/")).status_code == 404
        assert (await client.get("/healthz")).status_code == 200

    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text(
        "<!doctype html><title>Pocket Notes</title>", encoding="utf-8"
    )
    (tmp_path / "assets" / "index-a1b2.js").write_text(
        "export default 1;", encoding="utf-8"
    )
    mounted_app = create_app(_web_test_settings(notes_web_dir=str(tmp_path)))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=mounted_app), base_url="https://t"
    ) as client:
        redirect = await client.get("/notes", follow_redirects=False)
        assert redirect.status_code == 308
        assert redirect.headers["location"] == "/notes/"
        home = await client.get("/notes/")
        assert home.status_code == 200
        assert "Pocket Notes" in home.text
        assert home.headers["cache-control"] == "no-cache"
        asset = await client.get("/notes/assets/index-a1b2.js")
        assert asset.status_code == 200
        assert "immutable" in asset.headers["cache-control"]


def _load_caddy_route_script():
    script = (
        Path(__file__).resolve().parents[2]
        / "scripts"
        / "ensure-notes-caddy-route.py"
    )
    return runpy.run_path(str(script), run_name="ensure_notes_caddy")


CADDY_SITE_FIXTURES = (
    (
        "https://43.143.237.222 {\n"
        "\thandle /v1/* {\n\t\treverse_proxy 127.0.0.1:8787\n\t}\n"
        "\thandle /healthz {\n\t\treverse_proxy 127.0.0.1:8787\n\t}\n"
        "\thandle {\n\t\trespond 404\n\t}\n"
        "}\n"
    ),
    (
        "43.143.237.222 {\n"
        "\treverse_proxy /v1/* 127.0.0.1:8787\n"
        "\treverse_proxy /healthz 127.0.0.1:8787\n"
        "}\n"
    ),
    (
        "https://43.143.237.222 {\n"
        "\troute {\n"
        "\t\thandle /v1/* {\n\t\t\treverse_proxy 127.0.0.1:8787\n\t\t}\n"
        "\t\trespond 404\n"
        "\t}\n"
        "}\n"
    ),
)


def test_ensure_notes_caddy_route_variants_and_idempotency():
    mod = _load_caddy_route_script()
    prefix = "https://watch.example.com {\n\trespond 200\n}\n"
    for site in CADDY_SITE_FIXTURES:
        updated, changed = mod["ensure_notes_route"](
            text=prefix + site, host="43.143.237.222"
        )
        assert changed
        assert updated.startswith(prefix)
        assert "handle /notes* {" in updated
        again, changed_again = mod["ensure_notes_route"](
            text=updated, host="43.143.237.222"
        )
        assert not changed_again and again == updated

    full = "https://43.143.237.222 {\n\treverse_proxy 127.0.0.1:8787\n}\n"
    same, changed_full = mod["ensure_notes_route"](
        text=full, host="43.143.237.222"
    )
    assert not changed_full and same == full


def test_events_block_normalizes_and_exports_markdown():
    blk = normalize_block(
        {
            "id": "blk_ev1",
            "kind": "events",
            "text": "今日日程",
            "props": {"range": "today"},
        }
    )
    assert blk["kind"] == "events"
    assert blk["props"]["range"] == "today"
    note = dict(note_id="doc_ev", kind="doc", title="日程纪要")
    md = render_read_markdown(note, [blk])
    assert "日程" in md
    assert "blk_ev1" in md
