import json

import pytest

from helpers import run_loopback_server
from pocket_cloud import cli as cli_mod
from pocket_cloud.cli import CliError, run


def ns_env(namespace: str | None = None) -> dict:
    # No POCKET_TOKEN: plain data commands must work with URL + namespace.
    env = dict(POCKET_URL="http://test")
    if namespace is not None:
        env["POCKET_NAMESPACE"] = namespace
    return env


async def test_cli_events_without_token(client, capsys):
    await run(
        [
            "--namespace", "ns1", "event", "add",
            "--date", "2026-12-10", "--start", "09:00", "--end", "10:00",
            "--title", "CLI ns1", "--json",
        ],
        ns_env(),
        client,
    )
    created = json.loads(capsys.readouterr().out)
    assert created["title"] == "CLI ns1"

    await run(
        [
            "--namespace", "ns2", "event", "list",
            "--from", "2026-12-01", "--to", "2026-12-31", "--json",
        ],
        ns_env(),
        client,
    )
    assert json.loads(capsys.readouterr().out)["events"] == []

    await run(
        [
            "event", "list", "--from", "2026-12-01", "--to", "2026-12-31",
            "--json",
        ],
        ns_env("ns1"),
        client,
    )
    events = json.loads(capsys.readouterr().out)["events"]
    assert [ev["event_id"] for ev in events] == [created["event_id"]]


async def test_cli_empty_namespace_env_falls_back_to_default(client, capsys):
    # An empty POCKET_NAMESPACE must fall back to "default", not fail
    # namespace validation.
    env = dict(POCKET_URL="http://test", POCKET_NAMESPACE="")
    await run(
        [
            "event", "add",
            "--date", "2026-12-11", "--start", "09:00", "--end", "10:00",
            "--title", "Empty env", "--json",
        ],
        env,
        client,
    )
    created = json.loads(capsys.readouterr().out)
    await run(
        [
            "event", "list", "--from", "2026-12-01", "--to", "2026-12-31",
            "--json",
        ],
        ns_env(),
        client,
    )
    events = json.loads(capsys.readouterr().out)["events"]
    assert [ev["event_id"] for ev in events] == [created["event_id"]]


async def test_cli_todos_without_token(client, capsys):
    # Env namespace and --namespace flag compose; flag wins.
    await run(
        [
            "--namespace", "ns2", "todo", "add", "ns2 task", "--json",
        ],
        ns_env("ns1"),
        client,
    )
    todo = json.loads(capsys.readouterr().out)
    await run(["todo", "list", "--json"], ns_env("ns1"), client)
    assert json.loads(capsys.readouterr().out)["todos"] == []
    await run(["todo", "list", "--json"], ns_env("ns2"), client)
    todos = json.loads(capsys.readouterr().out)["todos"]
    assert [t["todo_id"] for t in todos] == [todo["todo_id"]]

    # toggle/delete stay inside the flag's namespace.
    await run(
        ["--namespace", "ns2", "todo", "toggle", todo["todo_id"], "--json"],
        ns_env(),
        client,
    )
    assert json.loads(capsys.readouterr().out)["done"] is True
    await run(["todo", "list", "--json"], ns_env("ns2"), client)
    assert json.loads(capsys.readouterr().out)["todos"][0]["done"] is True

    # No namespace anywhere -> default namespace, still tokenless.
    await run(["todo", "add", "default task", "--json"], ns_env(), client)
    capsys.readouterr()
    await run(["todo", "list", "--json"], ns_env(), client)
    assert len(json.loads(capsys.readouterr().out)["todos"]) == 1


async def test_cli_admin_commands_still_need_token(client, capsys):
    with pytest.raises(CliError, match="401"):
        await run(["token", "list", "--json"], ns_env("ns1"), client)
    with pytest.raises(CliError, match="401"):
        await run(
            [
                "--namespace", "ns1", "pair", "create", "--json",
            ],
            ns_env(),
            client,
        )
    capsys.readouterr()
    # With the bootstrap token the admin surface keeps working.
    admin_env = ns_env("ns1")
    admin_env["POCKET_TOKEN"] = "test-bootstrap-key"
    await run(["token", "list", "--json"], admin_env, client)
    assert "tokens" in json.loads(capsys.readouterr().out)


async def test_cli_sync_watch_namespace_no_token(client, app, capsys):
    await run(
        ["--namespace", "ns1", "todo", "add", "watch me", "--json"],
        ns_env(),
        client,
    )
    capsys.readouterr()
    await run(
        ["--namespace", "ns2", "todo", "add", "other ns", "--json"],
        ns_env(),
        client,
    )
    capsys.readouterr()
    async with run_loopback_server(app) as base_url:
        env = dict(POCKET_URL=base_url, POCKET_NAMESPACE="ns1")
        ack_only = await run(
            ["sync", "watch", "--from-seq", "0", "--limit", "0", "--json"],
            env,
        )
        assert ack_only["replayed"] == 1
        await run(
            ["sync", "watch", "--from-seq", "0", "--limit", "1", "--json"],
            env,
        )
        lines = [
            json.loads(line)
            for line in capsys.readouterr().out.strip().splitlines()
        ]
        assert len(lines) == 1
        assert lines[0]["payload"]["text"] == "watch me"
        assert lines[0]["namespace"] == "ns1"


def test_cli_base_url_flag(monkeypatch, capsys):
    captured = {}

    def fake_run(coro):
        captured["coro"] = coro
        coro.close()
        raise KeyboardInterrupt

    monkeypatch.setattr(
        cli_mod.sys,
        "argv",
        ["pocket-cloud", "--base-url", "http://x:1", "status"],
    )
    monkeypatch.setattr(cli_mod.asyncio, "run", fake_run)
    with pytest.raises(SystemExit) as exc_info:
        cli_mod.main()
    assert exc_info.value.code == 130
