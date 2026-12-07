from dataclasses import dataclass
from datetime import date, datetime, timedelta
from uuid import uuid4

from .errors import RpcError
from .event_model import (
    EVENT_COLUMNS,
    EVENT_FIELD_NAMES,
    REMINDER_POLICIES,
    REPEAT_RULES,
    annotate_conflicts,
    build_event_write_row,
    fetch_event_row,
    list_events,
    log_event_upsert,
    parse_optional_day,
    serialize_event,
    write_event_row,
)
from .sync_log import log_delete
from .validators import (
    parse_optional_id,
    parse_optional_revision,
    parse_required_id,
    verify_revision,
)

__all__ = [
    "EVENT_COLUMNS",
    "EVENT_FIELD_NAMES",
    "REMINDER_POLICIES",
    "REPEAT_RULES",
    "annotate_conflicts",
    "delete_event",
    "list_events",
    "serialize_event",
    "set_event",
]

EDIT_SCOPES = ("all", "single", "future")
EVENT_NOT_FOUND = ("EVENT_NOT_FOUND", "Event not found")


@dataclass(frozen=True)
class ScopeRequest:
    namespace: str
    scope: str
    inst_day: date | None

    @property
    def is_partial(self) -> bool:
        return self.scope != "all" and self.inst_day is not None


@dataclass(frozen=True)
class EventTarget:
    event_id: str
    next_rev: int
    existing: object
    req: ScopeRequest


def parse_scope(identity, params: dict) -> ScopeRequest:
    scope = params.get("scope") or "all"
    if scope not in EDIT_SCOPES:
        raise RpcError(422, "INVALID_SCOPE", "scope must be all/single/future")
    day = parse_optional_day(params.get("instance_date"), "instance_date")
    if scope != "all" and day is None:
        raise RpcError(422, "INSTANCE_DATE_REQUIRED", "instance_date required")
    return ScopeRequest(identity.namespace, scope, day)


async def apply_scope_to_master(
    conn, master_row, req: ScopeRequest, now: datetime
) -> None:
    mid = master_row[0]
    if master_row[6] == "none" or master_row[19] is not None:
        raise RpcError(422, "NOT_RECURRING_MASTER", "Not a recurring series")
    next_rev = master_row[17] + 1
    if req.scope == "single":
        days = sorted({*(master_row[14] or ()), req.inst_day})
        col, val = "excluded_dates", days
    else:
        col, val = "repeat_until", req.inst_day - timedelta(days=1)
    cursor = await conn.execute(
        f"UPDATE events SET {col} = %s, revision = %s, updated_at = %s "
        "WHERE namespace = %s AND event_id = %s RETURNING " + EVENT_COLUMNS,
        (val, next_rev, now, req.namespace, mid),
    )
    snapshot = serialize_event(await cursor.fetchone())
    await log_event_upsert(conn, req.namespace, snapshot)


async def find_detached_row(conn, req: ScopeRequest, master_id: str):
    cursor = await conn.execute(
        "SELECT " + EVENT_COLUMNS + " FROM events WHERE namespace = %s "
        "AND original_event_id = %s AND exception_date = %s "
        "AND deleted_at IS NULL",
        (req.namespace, master_id, req.inst_day),
    )
    return await cursor.fetchone()


def prepare_scoped_params(
    params: dict, master_id: str, req: ScopeRequest
) -> dict:
    scoped = dict(params)
    scoped.pop("base_revision", None)
    if req.scope == "single":
        scoped.update(
            repeat_rule="none",
            repeat_until=None,
            excluded_dates=[],
            original_event_id=master_id,
            exception_date=req.inst_day.isoformat(),
        )
    else:
        scoped.update(original_event_id=None, exception_date=None)
    return scoped


async def resolve_scoped_target(
    conn, req: ScopeRequest, raw_id: str, existing
) -> EventTarget:
    if req.scope == "single":
        detached = await find_detached_row(conn, req, raw_id)
        if detached is not None:
            return EventTarget(detached[0], detached[17] + 1, existing, req)
    return EventTarget(f"evt_{uuid4().hex}", 1, existing, req)


async def resolve_event_target(
    conn, req: ScopeRequest, params: dict
) -> EventTarget:
    raw_id = parse_optional_id(params.get("event_id"), "event_id")
    base_rev = parse_optional_revision(params.get("base_revision"))
    existing = (
        await fetch_event_row(conn, namespace=req.namespace, event_id=raw_id)
        if raw_id else None
    )
    if existing is None:
        if base_rev is not None:
            raise RpcError(409, "REVISION_CONFLICT", "Revision mismatch")
        return EventTarget(raw_id or f"evt_{uuid4().hex}", 1, None, req)
    restore = params.get("restore") is True
    if not restore or existing[19] is None:
        verify_revision(existing[17], existing[19], base_rev, EVENT_NOT_FOUND)
    if req.is_partial:
        return await resolve_scoped_target(conn, req, raw_id, existing)
    return EventTarget(raw_id, existing[17] + 1, existing, req)


async def set_event(ctx, conn, identity, params) -> dict:
    req = parse_scope(identity, params)
    target = await resolve_event_target(conn, req, params)
    now = ctx.clock()
    write_params = params
    if target.existing is not None and req.is_partial:
        await apply_scope_to_master(conn, target.existing, req, now)
        write_params = prepare_scoped_params(params, target.existing[0], req)
    entry = build_event_write_row(
        write_params,
        source=identity.source,
        target_id=target.event_id,
        meta=(target.next_rev, now),
    )
    snapshot = await write_event_row(conn, req.namespace, entry)
    return await log_event_upsert(conn, req.namespace, snapshot)


async def soft_delete_master(conn, identity, row, now: datetime) -> int:
    event_id, new_rev = row[0], row[17] + 1
    await conn.execute(
        "UPDATE events SET deleted_at = %s, revision = %s, updated_at = %s "
        "WHERE namespace = %s AND event_id = %s",
        (now, new_rev, now, identity.namespace, event_id),
    )
    await log_delete(
        conn, namespace=identity.namespace, entity_type="event",
        entity_id=event_id, revision=new_rev,
    )
    return new_rev


async def delete_event(ctx, conn, identity, params) -> dict:
    event_id = parse_required_id(params.get("event_id"), "event_id")
    base_rev = parse_optional_revision(params.get("base_revision"))
    req = parse_scope(identity, params)
    row = await fetch_event_row(
        conn, namespace=identity.namespace, event_id=event_id
    )
    if row is None:
        raise RpcError(404, EVENT_NOT_FOUND[0], EVENT_NOT_FOUND[1])
    verify_revision(row[17], row[19], base_rev, EVENT_NOT_FOUND)
    now = ctx.clock()
    if req.is_partial:
        if req.scope == "future" and req.inst_day <= row[1]:
            new_rev = await soft_delete_master(conn, identity, row, now)
        else:
            await apply_scope_to_master(conn, row, req, now)
            new_rev = row[17] + 1
        return dict(
            event_id=event_id, deleted=True, revision=new_rev, scope=req.scope
        )
    new_rev = await soft_delete_master(conn, identity, row, now)
    return dict(event_id=event_id, deleted=True, revision=new_rev)
