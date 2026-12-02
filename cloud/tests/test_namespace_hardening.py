import asyncio
import json

from psycopg.types.json import Jsonb

from helpers import run_loopback_server
from pocket_cloud.context import AppContext
from pocket_cloud.crypto import hash_secret
from pocket_cloud.rpc import hash_payload

BOOTSTRAP = "test-bootstrap-key"
BOOTSTRAP_TOKEN_ID = f"tok_bootstrap_{hash_secret(BOOTSTRAP)[:16]}"


async def post_raw(client, method, body, headers):
    return await client.post(f"/v1/rpc/{method}", json=body, headers=headers)


async def test_bootstrap_hides_global_tokens_from_namespace_identity(
    client,
):
    res = await post_raw(
        client,
        "sync.bootstrap",
        dict(params=dict()),
        {"X-Pocket-Namespace": "ns1"},
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["identity"]["kind"] == "namespace"
    assert data["tokens"] == []
    assert "integrations" in data and "agents" in data

    res = await post_raw(
        client,
        "sync.bootstrap",
        dict(params=dict()),
        {"Authorization": f"Bearer {BOOTSTRAP}"},
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["identity"]["kind"] == "bootstrap"
    assert any(t["token_id"] == BOOTSTRAP_TOKEN_ID for t in data["tokens"])


async def test_namespace_identity_default_source_is_web(client):
    # Creating a locked todo without an explicit source is denied.
    denied = await post_raw(
        client,
        "todo.set",
        dict(params=dict(text="locked", locked=True), request_id="hd-1"),
        {"X-Pocket-Namespace": "ns1"},
    )
    assert denied.status_code == 409
    assert denied.json()["error"]["code"] == "CLOUD_LOCKED"

    created = await post_raw(
        client,
        "todo.set",
        dict(
            params=dict(text="locked", locked=True),
            request_id="hd-2",
            source="local",
        ),
        {"X-Pocket-Namespace": "ns1"},
    )
    assert created.status_code == 200
    todo_id = created.json()["data"]["todo_id"]

    # Editing the locked todo without a source falls back to web -> denied.
    blocked = await post_raw(
        client,
        "todo.set",
        dict(
            params=dict(todo_id=todo_id, text="tamper"),
            request_id="hd-3",
        ),
        {"X-Pocket-Namespace": "ns1"},
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "CLOUD_LOCKED"

    # Explicit local keeps the advisory override semantics.
    allowed = await post_raw(
        client,
        "todo.set",
        dict(
            params=dict(todo_id=todo_id, text="local edit"),
            request_id="hd-4",
            source="local",
        ),
        {"X-Pocket-Namespace": "ns1"},
    )
    assert allowed.status_code == 200
    assert allowed.json()["data"]["text"] == "local edit"


async def test_malformed_authorization_never_degrades_anonymous(client):
    for bad_auth in ("Basic abc", "Bearer", "bearer abc", "Token x"):
        res = await post_raw(
            client,
            "todo.list",
            dict(params=dict()),
            {
                "Authorization": bad_auth,
                "X-Pocket-Namespace": "ns1",
            },
        )
        assert res.status_code == 401, bad_auth
        assert res.json()["error"]["code"] == "UNAUTHORIZED"
    # Empty header is treated as absent, not as a malformed credential.
    empty = await post_raw(
        client,
        "todo.list",
        dict(params=dict()),
        {"Authorization": "", "X-Pocket-Namespace": "ns1"},
    )
    assert empty.status_code == 200


async def test_ws_default_source_is_web(client, app):
    import websockets

    await post_raw(
        client,
        "todo.set",
        dict(
            params=dict(todo_id="todo_ws_def", text="locked", locked=True),
            request_id="hd-ws-1",
            source="local",
        ),
        {"X-Pocket-Namespace": "ns1"},
    )
    async with run_loopback_server(app) as base_url:
        ws = await websockets.connect(
            f"{base_url.replace('http', 'ws', 1)}/v1/link?namespace=ns1"
        )
        await ws.send(json.dumps(dict(type="HELLO", last_seq=0)))
        while True:
            frame = json.loads(await asyncio.wait_for(ws.recv(), 3))
            if frame["type"] == "HELLO_ACK":
                break
        # Default-source socket is web: lock override and alarm receipts
        # are both rejected.
        await ws.send(
            json.dumps(
                dict(
                    type="LOCK_OVERRIDE",
                    todo=dict(todo_id="todo_ws_def", text="x"),
                )
            )
        )
        reply = json.loads(await asyncio.wait_for(ws.recv(), 3))
        assert reply["type"] == "ERROR" and reply["code"] == "FORBIDDEN"
        await ws.send(
            json.dumps(
                dict(
                    type="ALARM_RECEIPT",
                    entity_type="todo",
                    entity_id="todo_ws_def",
                    status="EXECUTED",
                )
            )
        )
        reply = json.loads(await asyncio.wait_for(ws.recv(), 3))
        assert reply["type"] == "ERROR" and reply["code"] == "FORBIDDEN"
        await ws.close()


def test_standalone_lock_key_includes_namespace():
    ctx = AppContext(settings=None, pool=None)
    lock_a = ctx.standalone_lock(
        "todo.trigger", namespace="ns1", request_id="same-key"
    )
    lock_b = ctx.standalone_lock(
        "todo.trigger", namespace="ns2", request_id="same-key"
    )
    lock_a2 = ctx.standalone_lock(
        "todo.trigger", namespace="ns1", request_id="same-key"
    )
    assert lock_a is lock_a2
    assert lock_a is not lock_b


async def test_legacy_idempotency_hash_replays_in_default_namespace(
    client, app,
):
    params = dict(text="legacy replay")
    legacy_hash = hash_payload(
        dict(token_id=BOOTSTRAP_TOKEN_ID, source="local", params=params)
    )
    planted = dict(
        data=dict(todo_id="todo_legacy", text="legacy replay", revision=7)
    )
    async with app.state.ctx.pool.connection() as conn:
        await conn.execute(
            "INSERT INTO idempotency (namespace, method, request_id,"
            " payload_hash, response_body) VALUES ('default', 'todo.set',"
            " 'legacy-req-1', %s, %s)",
            (legacy_hash, Jsonb(planted)),
        )

    replay = await post_raw(
        client,
        "todo.set",
        dict(params=params, request_id="legacy-req-1"),
        {"Authorization": f"Bearer {BOOTSTRAP}"},
    )
    assert replay.status_code == 200
    assert replay.json()["data"]["todo_id"] == "todo_legacy"
    assert replay.json()["data"]["revision"] == 7
    # The replay must not have executed the write.
    listed = await post_raw(
        client,
        "todo.list",
        dict(params=dict()),
        {"Authorization": f"Bearer {BOOTSTRAP}"},
    )
    assert listed.json()["data"]["todos"] == []

    # Same request_id in another namespace is isolated by the DB key and
    # executes fresh.
    other = await post_raw(
        client,
        "todo.set",
        dict(params=params, request_id="legacy-req-1"),
        {"X-Pocket-Namespace": "ns-other"},
    )
    assert other.status_code == 200
    assert other.json()["data"]["revision"] == 1
    assert other.json()["data"]["todo_id"] != "todo_legacy"


async def test_legacy_idempotency_hash_replays_for_anonymous_no_source(
    client, app,
):
    # Records written while the anonymous default source was still
    # "local" carry that legacy value in their payload hash. A retry
    # without a declared source must replay them even though the
    # identity's effective source is now "web".
    params = dict(text="anon legacy replay")
    legacy_hash = hash_payload(
        dict(token_id="ns:default", source="local", params=params)
    )
    planted = dict(
        data=dict(
            todo_id="todo_anon_legacy", text="anon legacy replay", revision=3
        )
    )
    async with app.state.ctx.pool.connection() as conn:
        await conn.execute(
            "INSERT INTO idempotency (namespace, method, request_id,"
            " payload_hash, response_body) VALUES ('default', 'todo.set',"
            " 'legacy-anon-1', %s, %s)",
            (legacy_hash, Jsonb(planted)),
        )

    replay = await post_raw(
        client,
        "todo.set",
        dict(params=params, request_id="legacy-anon-1"),
        {"X-Pocket-Namespace": "default"},
    )
    assert replay.status_code == 200
    assert replay.json()["data"]["todo_id"] == "todo_anon_legacy"
    assert replay.json()["data"]["revision"] == 3
    listed = await post_raw(
        client,
        "todo.list",
        dict(params=dict()),
        {"X-Pocket-Namespace": "default"},
    )
    assert listed.json()["data"]["todos"] == []
