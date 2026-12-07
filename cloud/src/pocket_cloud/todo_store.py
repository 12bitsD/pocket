from datetime import datetime

from psycopg.rows import dict_row

from .sync_log import log_upsert

TODO_NOT_FOUND = ("TODO_NOT_FOUND", "Todo not found")

TODO_FIELD_NAMES = (
    "todo_id", "text", "assignee", "schedule_kind", "time_hhmm",
    "once_date", "weekly_dow", "timezone", "done", "enabled",
    "locked", "skip_next", "alarm_status", "next_fire_at",
    "ttl_seconds", "tags", "revision", "updated_at",
)
TODO_COLUMNS = ", ".join(TODO_FIELD_NAMES)
TODO_QUALIFIED = ", ".join("t." + col for col in TODO_FIELD_NAMES)

TODO_SNAPSHOT_SELECT = (
    "SELECT "
    + TODO_QUALIFIED
    + ", d.delivery_id, d.status, d.result_summary, d.completed_at "
    + "FROM todos t "
    + "LEFT JOIN LATERAL ("
    + "SELECT delivery_id, status, result_summary, completed_at "
    + "FROM deliveries WHERE todo_id = t.todo_id AND namespace = t.namespace "
    + "ORDER BY created_at DESC, scheduled_for DESC, delivery_id DESC LIMIT 1"
    + ") d ON t.assignee LIKE '@%%' AND t.assignee <> '@me' "
)


def serialize_todo(row) -> dict:
    return dict(
        todo_id=row[0],
        text=row[1],
        assignee=row[2],
        schedule_kind=row[3],
        time_hhmm=row[4],
        once_date=row[5].isoformat() if row[5] else None,
        weekly_dow=row[6],
        timezone=row[7],
        done=row[8],
        enabled=row[9],
        locked=row[10],
        skip_next=row[11],
        alarm_status=row[12],
        next_fire_at=row[13].isoformat() if row[13] else None,
        ttl_seconds=row[14],
        tags=list(row[15] or ()),
        revision=row[16],
        updated_at=row[17].isoformat(),
        last_delivery_id=row[18],
        last_delivery_status=row[19],
        result_summary=row[20],
        completed_at=row[21].isoformat() if row[21] else None,
    )


async def fetch_todo_snapshot(
    conn, *, namespace: str, todo_id: str
) -> dict | None:
    cursor = await conn.execute(
        TODO_SNAPSHOT_SELECT
        + "WHERE t.namespace = %s AND t.todo_id = %s AND t.deleted_at IS NULL",
        (namespace, todo_id),
    )
    row = await cursor.fetchone()
    return serialize_todo(row) if row is not None else None


async def sync_todo_snapshot(
    conn, *, namespace: str, todo_id: str
) -> dict | None:
    snapshot = await fetch_todo_snapshot(
        conn, namespace=namespace, todo_id=todo_id
    )
    if snapshot is not None:
        await log_upsert(
            conn,
            namespace=namespace,
            entity_type="todo",
            snapshot=snapshot,
        )
    return snapshot


async def bump_todo_sync(
    conn, *, namespace: str, todo_id: str, now: datetime
) -> dict | None:
    cursor = await conn.execute(
        """
        UPDATE todos
        SET revision = revision + 1, updated_at = %s
        WHERE namespace = %s AND todo_id = %s AND deleted_at IS NULL
        RETURNING todo_id
        """,
        (now, namespace, todo_id),
    )
    if await cursor.fetchone() is None:
        return None
    return await sync_todo_snapshot(conn, namespace=namespace, todo_id=todo_id)


async def cancel_pending_deliveries(
    conn, *, namespace: str, todo_id: str
) -> None:
    await conn.execute(
        """
        UPDATE deliveries
        SET status = 'CANCELLED', lease_until = NULL
        WHERE namespace = %s AND todo_id = %s
          AND status IN ('PENDING', 'DISPATCHING')
        """,
        (namespace, todo_id),
    )


async def fetch_todo_dict(
    conn, *, namespace: str, todo_id: str
) -> dict | None:
    async with conn.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            "SELECT " + TODO_COLUMNS + ", deleted_at FROM todos "
            "WHERE namespace = %s AND todo_id = %s",
            (namespace, todo_id),
        )
        return await cur.fetchone()


async def list_todos(ctx, conn, identity, params) -> dict:
    cursor = await conn.execute(
        TODO_SNAPSHOT_SELECT
        + "WHERE t.namespace = %s AND t.deleted_at IS NULL "
        + "ORDER BY t.done ASC, t.updated_at DESC, t.todo_id ASC",
        (identity.namespace,),
    )
    rows = await cursor.fetchall()
    return dict(todos=[serialize_todo(row) for row in rows])
