from helpers import RpcCallSpec, post_rpc


def set_params(**kwargs):
    return RpcCallSpec(params=kwargs, request_id=f"dpt-{kwargs['text']}")


async def test_plain_todo_keeps_once_date_without_schedule(client):
    res = await post_rpc(
        client, "todo.set",
        set_params(text="交年度报告", assignee="none", once_date="2026-11-30"),
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["assignee"] == "none"
    assert data["schedule_kind"] is None
    assert data["time_hhmm"] is None
    assert data["once_date"] == "2026-11-30"
    assert data["alarm_status"] == "NONE"
    assert data["next_fire_at"] is None

    listed = await post_rpc(client, "todo.list")
    todo = next(
        item for item in listed.json()["data"]["todos"]
        if item["todo_id"] == data["todo_id"]
    )
    assert todo["once_date"] == "2026-11-30"
    assert todo["schedule_kind"] is None


async def test_plain_todo_date_survives_edits_and_clears_explicitly(client):
    created = await post_rpc(
        client, "todo.set",
        set_params(text="续约域名", assignee="none", once_date="2026-12-01"),
    )
    data = created.json()["data"]

    edited = await post_rpc(
        client, "todo.set",
        RpcCallSpec(
            params=dict(
                todo_id=data["todo_id"],
                base_revision=data["revision"],
                text="续约域名（含 DNS）",
                assignee="none",
            ),
            request_id="dpt-edit-keep-date",
        ),
    )
    assert edited.status_code == 200
    assert edited.json()["data"]["once_date"] == "2026-12-01"

    cleared = await post_rpc(
        client, "todo.set",
        RpcCallSpec(
            params=dict(
                todo_id=data["todo_id"],
                base_revision=edited.json()["data"]["revision"],
                text="续约域名（含 DNS）",
                assignee="none",
                once_date=None,
            ),
            request_id="dpt-edit-clear-date",
        ),
    )
    assert cleared.status_code == 200
    assert cleared.json()["data"]["once_date"] is None


async def test_plain_todo_date_rejects_garbage_and_survives_toggle(client):
    bad = await post_rpc(
        client, "todo.set",
        set_params(text="坏日期", assignee="none", once_date="11/30"),
    )
    assert bad.status_code == 422

    created = await post_rpc(
        client, "todo.set",
        set_params(text="交报告", assignee="none", once_date="2026-11-30"),
    )
    data = created.json()["data"]
    toggled = await post_rpc(
        client, "todo.toggle",
        RpcCallSpec(
            params=dict(todo_id=data["todo_id"],
                        base_revision=data["revision"]),
            request_id="dpt-toggle",
        ),
    )
    assert toggled.status_code == 200
    body = toggled.json()["data"]
    assert body["done"] is True
    assert body["once_date"] == "2026-11-30"
    assert body["schedule_kind"] is None
    assert body["next_fire_at"] is None


async def test_plain_todo_date_is_never_scheduled_for_agents(client):
    created = await post_rpc(
        client, "todo.set",
        set_params(text="看起来像待办", assignee="none",
                   once_date="2026-11-30"),
    )
    data = created.json()["data"]
    assert data["next_fire_at"] is None
    assert data["alarm_status"] == "NONE"

    trigger = await post_rpc(
        client, "todo.trigger",
        RpcCallSpec(params=dict(todo_id=data["todo_id"]),
                    request_id="dpt-trigger"),
    )
    assert trigger.status_code == 422
