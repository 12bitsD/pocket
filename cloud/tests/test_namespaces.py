import asyncio
from datetime import datetime, timezone
import json

import httpx
import pytest
import websockets

from helpers import (
    MutableClock,
    attach_mock_http,
    run_loopback_server,
)
from pocket_cloud.scheduler import run_scheduler_tick


async def post_ns(
    client,
    method: str,
    namespace: str | None,
    **options,
) -> httpx.Response:
    params = options.get("params")
    request_id = options.get("request_id")
    token = options.get("token")
    source = options.get("source")
    body = dict(params=params or dict())
    if request_id is not None:
        body["request_id"] = request_id
    if source is not None:
        body["source"] = source
    headers = dict()
    if namespace is not None:
        headers["X-Pocket-Namespace"] = namespace
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    return await client.post(f"/v1/rpc/{method}", json=body, headers=headers)


async def send_json(ws, payload: dict) -> None:
    await ws.send(json.dumps(payload))


async def recv_json(ws, timeout: float = 3.0) -> dict:
    raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    return json.loads(raw)


async def connect_ns(base_url: str, namespace: str, last_seq: int = 0):
    ws_base = base_url.replace("http", "ws", 1)
    ws = await websockets.connect(
        f"{ws_base}/v1/link?namespace={namespace}"
    )
    await send_json(ws, dict(type="HELLO", last_seq=last_seq))
    replayed = []
    while True:
        frame = await recv_json(ws)
        if frame["type"] == "HELLO_ACK":
            return ws, replayed, frame
        replayed.append(frame)


def event_params(title: str, event_id: str | None = None) -> dict:
    params = dict(
        event_date="2026-12-10", start_hhmm="09:00", end_hhmm="10:00",
        title=title,
    )
    if event_id is not None:
        params["event_id"] = event_id
    return params


async def test_namespace_validation_and_default(client):
    res = await post_ns(
        client, "event.set", "bad/ns", params=event_params("X"),
        request_id="ns-bad-1",
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INVALID_NAMESPACE"
    res = await post_ns(
        client, "event.set", "-leading", params=event_params("X"),
        request_id="ns-bad-2",
    )
    assert res.status_code == 422
    res = await post_ns(
        client, "event.set", "a" * 33, params=event_params("X"),
        request_id="ns-bad-3",
    )
    assert res.status_code == 422
    # Uppercase is normalized to lowercase.
    res = await post_ns(
        client, "event.set", "Team-A", params=event_params("Norm"),
        request_id="ns-norm-1",
    )
    assert res.status_code == 200
    res = await post_ns(client, "event.list", "team-a", params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    titles = [ev["title"] for ev in res.json()["data"]["events"]]
    assert titles == ["Norm"]
    # No namespace header falls back to default (old-client compatible).
    res = await post_ns(client, "event.list", None, params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    assert res.json()["data"]["events"] == []


async def test_same_event_id_isolated_crud(client):
    for ns, title in (("ns1", "One"), ("ns2", "Two")):
        res = await post_ns(
            client, "event.set", ns, params=event_params(title, "evt_shared"),
            request_id=f"ev-{ns}-1",
        )
        assert res.status_code == 200
    res = await post_ns(client, "event.list", "ns1", params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    assert [ev["title"] for ev in res.json()["data"]["events"]] == ["One"]
    res = await post_ns(client, "event.list", "ns2", params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    assert [ev["title"] for ev in res.json()["data"]["events"]] == ["Two"]
    # Update in ns1 only.
    res = await post_ns(
        client, "event.set", "ns1",
        params=event_params("One-edited", "evt_shared"), request_id="ev-ns1-2",
    )
    assert res.json()["data"]["revision"] == 2
    res = await post_ns(client, "event.list", "ns2", params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    assert [ev["title"] for ev in res.json()["data"]["events"]] == ["Two"]
    # Delete in ns1 only.
    res = await post_ns(
        client, "event.delete", "ns1", params=dict(event_id="evt_shared"),
        request_id="ev-ns1-del",
    )
    assert res.json()["data"]["deleted"] is True
    res = await post_ns(
        client, "event.delete", "ns1", params=dict(event_id="evt_shared"),
        request_id="ev-ns1-del2",
    )
    assert res.status_code == 404
    res = await post_ns(client, "event.list", "ns2", params=dict(
        start_date="2026-12-01", end_date="2026-12-31"
    )
)
    assert [ev["title"] for ev in res.json()["data"]["events"]] == ["Two"]


async def test_same_todo_id_and_idempotency_key(client):
    params = dict(todo_id="todo_shared", text="shared")
    res1 = await post_ns(
        client, "todo.set", "ns1", params=params, request_id="same-request-id"
    )
    res2 = await post_ns(
        client, "todo.set", "ns2", params=params, request_id="same-request-id"
    )
    assert res1.status_code == 200 and res2.status_code == 200
    assert res1.json()["data"]["todo_id"] == res2.json()["data"]["todo_id"]
    # Replaying the same key inside one namespace returns the cached write.
    replay = await post_ns(
        client, "todo.set", "ns1", params=params, request_id="same-request-id"
    )
    assert replay.json()["data"]["revision"] == 1
    # Same key with a different payload inside ns1 conflicts; ns2 can keep
    # using the key for its own writes independently.
    conflict = await post_ns(
        client, "todo.set", "ns1", params=dict(todo_id="todo_shared", text="x"),
        request_id="same-request-id",
    )
    assert conflict.status_code == 409
    other = await post_ns(
        client, "todo.set", "ns2", params=dict(todo_id="todo_shared", text="x"),
        request_id="same-request-id-2",
    )
    assert other.status_code == 200
    assert other.json()["data"]["revision"] == 2
    # Toggle in ns1 does not touch ns2.
    res = await post_ns(
        client, "todo.toggle", "ns1", params=dict(todo_id="todo_shared"),
        request_id="tg-ns1",
    )
    assert res.json()["data"]["done"] is True
    res = await post_ns(client, "todo.list", "ns2")
    assert res.json()["data"]["todos"][0]["done"] is False
    # Delete in ns1 leaves ns2 intact.
    res = await post_ns(
        client, "todo.delete", "ns1", params=dict(todo_id="todo_shared"),
        request_id="del-ns1",
    )
    assert res.json()["data"]["deleted"] is True
    res = await post_ns(client, "todo.list", "ns2")
    assert len(res.json()["data"]["todos"]) == 1


async def register_namespaced_agents(client):
    for ns, port in (("ns1", 18081), ("ns2", 18082)):
        res = await post_ns(
            client, "agent.set", ns,
            params=dict(
                agent_id="@bot", name=f"Bot-{ns}",
                endpoint_url=f"http://127.0.0.1:{port}",
                credential=f"secret-{ns}",
            ),
            request_id=f"agent-{ns}",
        )
        assert res.status_code == 200


async def test_agents_isolated(client):
    await register_namespaced_agents(client)
    res = await post_ns(client, "agent.list", "ns1")
    agents = res.json()["data"]["agents"]
    assert [a["endpoint_url"] for a in agents] == ["http://127.0.0.1:18081"]
    res = await post_ns(client, "agent.list", "ns2")
    agents = res.json()["data"]["agents"]
    assert [a["endpoint_url"] for a in agents] == ["http://127.0.0.1:18082"]
    # ns2's agent can be revoked without affecting ns1's.
    res = await post_ns(
        client, "agent.revoke", "ns2", params=dict(agent_id="@bot"),
        request_id="rev-ns2",
    )
    assert res.status_code == 200
    res = await post_ns(client, "agent.list", "ns1")
    assert res.json()["data"]["agents"][0]["active"] is True


async def test_todo_trigger_isolated(client, app):
    seen = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(200, json=dict(ok=True))

    await register_namespaced_agents(client)
    # Same todo id assigned to @bot in both namespaces.
    todo = dict(
        todo_id="todo_agent", text="ping", assignee="@bot",
        schedule_kind="daily", time_hhmm="08:00",
    )
    await post_ns(client, "todo.set", "ns1", params=todo, request_id="t-ns1")
    await post_ns(client, "todo.set", "ns2", params=todo, request_id="t-ns2")
    async with attach_mock_http(app, handler):
        res = await post_ns(
            client, "todo.trigger", "ns1", params=dict(todo_id="todo_agent"),
            request_id="trg-ns1",
        )
        assert res.status_code == 200
        assert res.json()["data"]["status"] == "COMPLETED"
    assert len(seen) == 1
    # The webhook carries ns1's todo; ns2 got no delivery.
    res = await post_ns(client, "todo.list", "ns1")
    assert res.json()["data"]["todos"][0]["last_delivery_status"] == (
        "COMPLETED"
    )
    res = await post_ns(client, "todo.list", "ns2")
    assert res.json()["data"]["todos"][0]["last_delivery_id"] is None


async def test_sync_bootstrap_and_ws_push_isolated(client, app):
    async with run_loopback_server(app) as base_url:
        ws1, _, ack1 = await connect_ns(base_url, "ns1")
        ws2, _, ack2 = await connect_ns(base_url, "ns2")
        assert ack1["replayed"] == 0 and ack2["replayed"] == 0
        res = await post_ns(
            client, "event.set", "ns1", params=event_params("Only-ns1"),
            request_id="ws-ev-1",
        )
        assert res.status_code == 200
        frame = await recv_json(ws1)
        assert frame["type"] == "SYNC_PUSH"
        assert frame["entity_id"] == res.json()["data"]["event_id"]
        # ns2 must not receive ns1's frame.
        with pytest.raises(asyncio.TimeoutError):
            await recv_json(ws2, timeout=0.3)
        # A write in ns2 reaches only ns2.
        await post_ns(
            client, "todo.set", "ns2", params=dict(text="ns2 todo"),
            request_id="ws-td-1",
        )
        frame = await recv_json(ws2)
        assert frame["type"] == "SYNC_PUSH"
        with pytest.raises(asyncio.TimeoutError):
            await recv_json(ws1, timeout=0.3)
        await ws1.close()
        await ws2.close()
    # Bootstrap snapshots are namespace-scoped, including latest_seq.
    res = await post_ns(client, "sync.bootstrap", "ns1")
    data = res.json()["data"]
    titles = [ev["title"] for ev in data["events"]]
    assert titles == ["Only-ns1"]
    assert data["todos"] == []
    assert data["latest_seq"] >= 1
    res = await post_ns(client, "sync.bootstrap", "ns2")
    data = res.json()["data"]
    assert data["events"] == []
    assert [t["text"] for t in data["todos"]] == ["ns2 todo"]


async def test_scheduler_dispatch_isolated(client, app):
    clock = MutableClock(datetime(2026, 12, 1, tzinfo=timezone.utc))
    app.state.ctx.clock = clock
    seen = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(200, json=dict(ok=True))

    for ns in ("ns1", "ns2"):
        await post_ns(
            client, "agent.set", ns,
            params=dict(
                agent_id="@bot", name="Bot",
                endpoint_url="http://127.0.0.1:18090",
                credential="s",
            )
,
            request_id=f"ag-{ns}",
        )
        await post_ns(
            client, "todo.set", ns,
            params=dict(
                todo_id="todo_due", text=f"due-{ns}", assignee="@bot",
                schedule_kind="once", time_hhmm="08:00",
                once_date="2026-12-01", timezone="UTC",
            )
,
            request_id=f"td-{ns}",
        )
    clock.advance(minutes=481)
    async with attach_mock_http(app, handler):
        await run_scheduler_tick(app.state.ctx)
    assert len(seen) == 2
    res = await post_ns(client, "todo.list", "ns1")
    todo1 = res.json()["data"]["todos"][0]
    res = await post_ns(client, "todo.list", "ns2")
    todo2 = res.json()["data"]["todos"][0]
    assert todo1["last_delivery_status"] == "COMPLETED"
    assert todo2["last_delivery_status"] == "COMPLETED"
    assert todo1["last_delivery_id"] != todo2["last_delivery_id"]
    prompts = sorted(item["prompt"] for item in seen)
    assert prompts == ["due-ns1", "due-ns2"]


async def test_admin_surface_still_requires_bearer(client):
    # pairing.create / token.* keep the old bearer requirement.
    res = await post_ns(client, "token.list", "ns1", request_id="adm-1")
    assert res.status_code == 401
    res = await post_ns(
        client, "token.create", "ns1",
        params=dict(kind="web", label="W"), request_id="adm-2",
    )
    assert res.status_code == 401
    res = await post_ns(
        client, "pairing.create", "ns1", request_id="adm-3",
        token="test-bootstrap-key",
    )
    assert res.status_code == 200
    # Invalid bearer never falls back to the namespace identity.
    res = await post_ns(
        client, "todo.list", "ns1", token="not-a-token"
    )
    assert res.status_code == 401
    # Bootstrap bearer + explicit namespace scopes data to that namespace.
    res = await post_ns(
        client, "todo.set", "ns1", params=dict(text="via token"),
        request_id="adm-4",
        token="test-bootstrap-key",
    )
    assert res.status_code == 200
    res = await post_ns(client, "todo.list", "ns2")
    assert res.json()["data"]["todos"] == []
    res = await post_ns(client, "todo.list", "ns1")
    assert len(res.json()["data"]["todos"]) == 1


async def test_ws_namespace_source_lock_semantics(client, app):
    await post_ns(
        client, "todo.set", "ns1",
        params=dict(todo_id="todo_ws_lock", text="locked", locked=True),
        request_id="wsl-1",
        source="local",
    )

    async def connect_src(base_url: str, source: str):
        ws = await websockets.connect(
            f"{base_url.replace('http', 'ws', 1)}/v1/link?namespace=ns1"
        )
        await send_json(ws, dict(type="HELLO", last_seq=0, source=source))
        while True:
            frame = await recv_json(ws)
            if frame["type"] == "HELLO_ACK":
                return ws

    async with run_loopback_server(app) as base_url:
        override = dict(
            type="LOCK_OVERRIDE",
            todo=dict(todo_id="todo_ws_lock", text="locked"),
        )
        ws_web = await connect_src(base_url, "web")
        await send_json(ws_web, override)
        reply = await recv_json(ws_web)
        assert reply["type"] == "ERROR" and reply["code"] == "FORBIDDEN"
        # Alarm receipts are device/local-only too.
        await send_json(
            ws_web,
            dict(
                type="ALARM_RECEIPT", entity_type="todo",
                entity_id="todo_ws_lock", status="EXECUTED",
            ),
        )
        reply = await recv_json(ws_web)
        assert reply["type"] == "ERROR" and reply["code"] == "FORBIDDEN"
        await ws_web.close()

        ws_local = await connect_src(base_url, "local")
        await send_json(ws_local, override)
        while True:
            reply = await recv_json(ws_local)
            if reply["type"] in ("OVERRIDE_ACK", "ERROR"):
                break
        assert reply["type"] == "OVERRIDE_ACK"
        assert reply["todo_id"] == "todo_ws_lock"
        await ws_local.close()
    # The local override only touched ns1's todo.
    res = await post_ns(client, "todo.list", "ns1")
    assert res.json()["data"]["todos"][0]["revision"] == 2


async def test_locked_todo_cross_namespace_and_source(client):
    await post_ns(
        client, "todo.set", "ns1",
        params=dict(todo_id="todo_locked", text="locked", locked=True),
        request_id="lk-1",
        source="local",
    )
    await post_ns(
        client, "todo.set", "ns2",
        params=dict(todo_id="todo_locked", text="locked", locked=True),
        request_id="lk-2",
        source="local",
    )
    # Non-local source cannot modify a locked todo, even in its namespace.
    res = await post_ns(
        client, "todo.toggle", "ns1", params=dict(todo_id="todo_locked"),
        request_id="lk-3",
        source="web",
    )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "CLOUD_LOCKED"
    # Local source inside its own namespace may.
    res = await post_ns(
        client, "todo.toggle", "ns1", params=dict(todo_id="todo_locked"),
        request_id="lk-4",
        source="local",
    )
    assert res.status_code == 200
    # ns2's locked todo is untouched by ns1's local override.
    res = await post_ns(
        client, "todo.toggle", "ns2", params=dict(todo_id="todo_locked"),
        request_id="lk-5",
        source="local",
    )
    assert res.status_code == 200
    assert res.json()["data"]["revision"] == 2
