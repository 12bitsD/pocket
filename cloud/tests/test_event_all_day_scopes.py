from helpers import RpcCallSpec, post_rpc


async def create_weekday_series(client) -> dict:
    res = await post_rpc(
        client,
        "event.set",
        RpcCallSpec(
            params=dict(
                event_date="2026-12-07",
                start_hhmm="09:00",
                end_hhmm="10:00",
                title="晨会",
                repeat_rule="weekdays",
                notes="会议室 4B",
            ),
            request_id="seed-series",
        ),
    )
    assert res.status_code == 200
    return res.json()["data"]


async def list_days(client) -> dict[str, list[dict]]:
    res = await post_rpc(
        client,
        "event.list",
        RpcCallSpec(
            params=dict(start_date="2026-12-07", end_date="2026-12-16")
        ),
    )
    assert res.status_code == 200
    out: dict[str, list[dict]] = {}
    for ev in res.json()["data"]["events"]:
        out.setdefault(ev["instance_date"], []).append(ev)
    return out


async def test_all_day_and_notes_roundtrip_without_false_conflict(client):
    res = await post_rpc(
        client,
        "event.set",
        RpcCallSpec(
            params=dict(
                event_date="2026-12-07",
                all_day=True,
                title="出行日",
                notes="虹桥 T2\n07:30 出发",
            ),
            request_id="allday-1",
        ),
    )
    assert res.status_code == 200
    saved = res.json()["data"]
    assert saved["all_day"] is True
    assert "虹桥 T2" in saved["notes"]

    await create_weekday_series(client)
    days = await list_days(client)
    mon = days["2026-12-07"]
    assert mon[0]["all_day"] is True
    assert all(not item["has_conflict"] for item in mon)


async def test_recurring_single_delete_and_detached_edit(client):
    master = await create_weekday_series(client)
    mid = master["event_id"]

    del_single = await post_rpc(
        client,
        "event.delete",
        RpcCallSpec(
            params=dict(
                event_id=mid, scope="single", instance_date="2026-12-08"
            ),
            request_id="del-single",
        ),
    )
    assert del_single.status_code == 200
    days = await list_days(client)
    assert "2026-12-08" not in days
    assert len(days["2026-12-09"]) == 1

    edit_single = await post_rpc(
        client,
        "event.set",
        RpcCallSpec(
            params=dict(
                event_id=mid,
                scope="single",
                instance_date="2026-12-09",
                event_date="2026-12-09",
                start_hhmm="14:00",
                end_hhmm="15:00",
                title="改期晨会",
            ),
            request_id="edit-single",
        ),
    )
    assert edit_single.status_code == 200
    detached = edit_single.json()["data"]
    assert detached["original_event_id"] == mid
    assert detached["repeat_rule"] == "none"

    days = await list_days(client)
    assert [e["title"] for e in days["2026-12-09"]] == ["改期晨会"]
    assert days["2026-12-10"][0]["title"] == "晨会"


async def test_recurring_future_edit_splits_series(client):
    master = await create_weekday_series(client)
    edit_future = await post_rpc(
        client,
        "event.set",
        RpcCallSpec(
            params=dict(
                event_id=master["event_id"],
                scope="future",
                instance_date="2026-12-11",
                event_date="2026-12-11",
                start_hhmm="10:00",
                end_hhmm="11:00",
                title="新作息晨会",
                repeat_rule="weekdays",
            ),
            request_id="edit-future",
        ),
    )
    assert edit_future.status_code == 200
    days = await list_days(client)
    assert [e["title"] for e in days["2026-12-10"]] == ["晨会"]
    assert [e["title"] for e in days["2026-12-11"]] == ["新作息晨会"]
    assert [e["title"] for e in days["2026-12-14"]] == ["新作息晨会"]


async def test_restore_soft_deleted_event_keeps_id(client):
    ev = (
        await post_rpc(
            client,
            "event.set",
            RpcCallSpec(
                params=dict(
                    event_date="2026-12-07",
                    start_hhmm="09:00",
                    end_hhmm="10:00",
                    title="撤销日程",
                ),
                request_id="ev-restore-seed",
            ),
        )
    ).json()["data"]
    await post_rpc(
        client,
        "event.delete",
        RpcCallSpec(
            params=dict(event_id=ev["event_id"]), request_id="ev-restore-del"
        ),
    )
    restored = await post_rpc(
        client,
        "event.set",
        RpcCallSpec(
            params=dict(
                event_id=ev["event_id"],
                event_date="2026-12-07",
                start_hhmm="09:00",
                end_hhmm="10:00",
                title="撤销日程",
                restore=True,
            ),
            request_id="ev-restore-up",
        ),
    )
    assert restored.status_code == 200
    assert restored.json()["data"]["event_id"] == ev["event_id"]


async def test_restore_soft_deleted_todo_keeps_id(client):
    td = (
        await post_rpc(
            client,
            "todo.set",
            RpcCallSpec(
                params=dict(text="撤销待办", assignee="none"),
                request_id="td-restore-seed",
            ),
        )
    ).json()["data"]
    await post_rpc(
        client,
        "todo.delete",
        RpcCallSpec(
            params=dict(todo_id=td["todo_id"]), request_id="td-restore-del"
        ),
    )
    td_back = await post_rpc(
        client,
        "todo.set",
        RpcCallSpec(
            params=dict(
                todo_id=td["todo_id"],
                text="撤销待办",
                assignee="none",
                restore=True,
            ),
            request_id="td-restore-up",
        ),
    )
    assert td_back.status_code == 200
    assert td_back.json()["data"]["todo_id"] == td["todo_id"]
