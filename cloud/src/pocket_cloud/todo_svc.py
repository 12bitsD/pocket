from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from .agents import ensure_active_agent, validate_agent_id
from .errors import RpcError
from .sync_log import log_delete, log_upsert
from .todo_cron import (
    TodoFlags,
    TodoSpec,
    build_todo_spec,
    derive_runtime_fields,
    ensure_lock_access,
    is_agent_assignee,
    window_from_row,
)
from .todo_store import (
    TODO_COLUMNS,
    TODO_FIELD_NAMES,
    TODO_NOT_FOUND,
    bump_todo_sync,
    cancel_pending_deliveries,
    fetch_todo_dict,
    fetch_todo_snapshot,
    list_todos,
    sync_todo_snapshot,
)
from .validators import (
    parse_optional_id,
    parse_optional_revision,
    parse_required_id,
    verify_revision,
)

__all__ = [
    "bump_todo_sync",
    "delete_todo",
    "list_todos",
    "set_todo",
    "sync_todo_snapshot",
    "toggle_todo",
]


@dataclass(frozen=True)
class TodoWriteEntry:
    todo_id: str
    spec: TodoSpec
    revision: int
    updated_at: datetime


async def validate_assignee(conn, namespace: str, assignee) -> None:
    if assignee in ("none", "@me"):
        return
    validate_agent_id(assignee)
    await ensure_active_agent(conn, namespace=namespace, agent_id=assignee)


def should_cancel_pending(existing: dict, spec: TodoSpec) -> bool:
    if not is_agent_assignee(existing["assignee"]):
        return False
    win = spec.window
    new_key = (
        spec.assignee,
        spec.enabled and not spec.done,
        win.schedule_kind if win else None,
        win.time_hhmm if win else None,
        win.once_date if win else None,
        win.weekly_dow if win else None,
        spec.timezone_name,
    )
    old_key = (
        existing["assignee"],
        existing["enabled"] and not existing["done"],
        existing["schedule_kind"],
        existing["time_hhmm"],
        existing["once_date"],
        existing["weekly_dow"],
        existing["timezone"],
    )
    return new_key != old_key


async def write_todo_row(
    conn, namespace: str, entry: TodoWriteEntry
) -> dict:
    spec = entry.spec
    win = spec.window
    values = (
        namespace,
        entry.todo_id, spec.text, spec.assignee,
        win.schedule_kind if win else None,
        win.time_hhmm if win else None,
        win.once_date if win else spec.once_date,
        win.weekly_dow if win else None,
        spec.timezone_name, spec.done, spec.enabled, spec.locked,
        spec.skip_next, spec.alarm_status, spec.next_fire_at,
        spec.ttl_seconds, list(spec.tags), entry.revision, entry.updated_at,
    )
    sql = (
        "INSERT INTO todos (namespace, "
        + TODO_COLUMNS
        + ") VALUES ("
        + ", ".join(["%s"] * (len(TODO_FIELD_NAMES) + 1))
        + ") ON CONFLICT (namespace, todo_id) DO UPDATE SET "
        + ", ".join(
            f"{col} = EXCLUDED.{col}"
            for col in TODO_FIELD_NAMES
            if col != "todo_id"
        )
        + ", deleted_at = NULL"
    )
    await conn.execute(sql, values)
    return await fetch_todo_snapshot(
        conn, namespace=namespace, todo_id=entry.todo_id
    )


def guard_existing_todo(
    existing: dict, identity, base_rev, *, restore: bool = False
) -> None:
    if restore and existing["deleted_at"] is not None:
        return
    verify_revision(
        existing["revision"], existing["deleted_at"], base_rev, TODO_NOT_FOUND
    )
    ensure_lock_access(identity, existing)


async def load_active_todo(conn, identity, params: dict) -> dict:
    todo_id = parse_required_id(params.get("todo_id"), "todo_id")
    base_rev = parse_optional_revision(params.get("base_revision"))
    row = await fetch_todo_dict(
        conn, namespace=identity.namespace, todo_id=todo_id
    )
    if row is None:
        raise RpcError(404, TODO_NOT_FOUND[0], TODO_NOT_FOUND[1])
    guard_existing_todo(row, identity, base_rev)
    return row


async def set_todo(ctx, conn, identity, params) -> dict:
    namespace = identity.namespace
    raw_id = parse_optional_id(params.get("todo_id"), "todo_id")
    base_rev = parse_optional_revision(params.get("base_revision"))
    existing = (
        await fetch_todo_dict(conn, namespace=namespace, todo_id=raw_id)
        if raw_id
        else None
    )
    if existing is None and base_rev is not None:
        raise RpcError(409, "REVISION_CONFLICT", "Revision mismatch")
    if existing is not None:
        guard_existing_todo(
            existing, identity, base_rev, restore=params.get("restore") is True
        )
    await validate_assignee(conn, namespace, params.get("assignee", "none"))
    now = ctx.clock()
    spec = build_todo_spec(identity, params, existing, now)
    target_id = raw_id or f"todo_{uuid4().hex}"
    next_rev = (existing["revision"] + 1) if existing is not None else 1
    if existing is not None and should_cancel_pending(existing, spec):
        await cancel_pending_deliveries(
            conn, namespace=namespace, todo_id=target_id
        )
    entry = TodoWriteEntry(target_id, spec, next_rev, now)
    snapshot = await write_todo_row(conn, namespace, entry)
    await log_upsert(
        conn,
        namespace=namespace,
        entity_type="todo",
        snapshot=snapshot,
    )
    return snapshot


def flip_todo_flags(row: dict) -> TodoFlags:
    kind = row["schedule_kind"]
    if kind is None or kind == "once":
        new_done = not row["done"]
        if new_done:
            new_enabled = False if kind == "once" else row["enabled"]
            return TodoFlags(row["locked"], True, new_enabled, False)
        return TodoFlags(row["locked"], False, True, row["skip_next"])
    new_enabled = not row["enabled"]
    skip = row["skip_next"] if new_enabled else False
    return TodoFlags(row["locked"], row["done"], new_enabled, skip)


async def toggle_todo(ctx, conn, identity, params) -> dict:
    row = await load_active_todo(conn, identity, params)
    todo_id = row["todo_id"]
    now = ctx.clock()
    window = window_from_row(row)
    flags = flip_todo_flags(row)
    runtime = derive_runtime_fields(row["assignee"], window, flags, now)
    if not (flags.enabled and not flags.done):
        await cancel_pending_deliveries(
            conn, namespace=identity.namespace, todo_id=todo_id
        )
    await conn.execute(
        """
        UPDATE todos SET
            done = %s, enabled = %s, skip_next = %s,
            alarm_status = %s, next_fire_at = %s,
            revision = %s, updated_at = %s
        WHERE namespace = %s AND todo_id = %s
        """,
        (
            flags.done,
            flags.enabled,
            runtime.skip_next,
            runtime.alarm_status,
            runtime.next_fire_at,
            row["revision"] + 1,
            now,
            identity.namespace,
            todo_id,
        ),
    )
    return await sync_todo_snapshot(
        conn, namespace=identity.namespace, todo_id=todo_id
    )


async def delete_todo(ctx, conn, identity, params) -> dict:
    row = await load_active_todo(conn, identity, params)
    todo_id = row["todo_id"]
    now = ctx.clock()
    new_rev = row["revision"] + 1
    await cancel_pending_deliveries(
        conn, namespace=identity.namespace, todo_id=todo_id
    )
    await conn.execute(
        """
        UPDATE todos SET
            deleted_at = %s, next_fire_at = NULL,
            revision = %s, updated_at = %s
        WHERE namespace = %s AND todo_id = %s
        """,
        (now, new_rev, now, identity.namespace, todo_id),
    )
    await log_delete(
        conn,
        namespace=identity.namespace,
        entity_type="todo",
        entity_id=todo_id,
        revision=new_rev,
    )
    return dict(todo_id=todo_id, deleted=True, revision=new_rev)
