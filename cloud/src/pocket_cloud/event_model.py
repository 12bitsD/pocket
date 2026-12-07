from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .errors import RpcError
from .sync_log import log_upsert
from .validators import (
    parse_hhmm,
    parse_int_bounds,
    parse_iso_date,
    parse_optional_id,
    require_text,
)

REPEAT_RULES = ("none", "daily", "weekdays", "weekly")
REMINDER_POLICIES = ("none", "notify", "alarm")

EVENT_FIELD_NAMES = (
    "event_id", "event_date", "start_hhmm", "end_hhmm", "title", "location",
    "repeat_rule", "reminder_policy", "reminder_offset_minutes",
    "alarm_status", "source", "all_day", "notes", "repeat_until",
    "excluded_dates", "original_event_id", "exception_date",
    "revision", "updated_at",
)
EVENT_COLUMNS = ", ".join(EVENT_FIELD_NAMES)
EVENT_UPSERT_SQL = (
    "INSERT INTO events (namespace, "
    + EVENT_COLUMNS
    + ") VALUES ("
    + ", ".join(["%s"] * (len(EVENT_FIELD_NAMES) + 1))
    + ") ON CONFLICT (namespace, event_id) DO UPDATE SET "
    + ", ".join(
        f"{col} = EXCLUDED.{col}"
        for col in EVENT_FIELD_NAMES
        if col != "event_id"
    )
    + ", deleted_at = NULL RETURNING "
    + EVENT_COLUMNS
)
EVENT_SELECT_BY_ID = (
    "SELECT " + EVENT_COLUMNS + ", deleted_at FROM events "
    "WHERE namespace = %s AND event_id = %s"
)


@dataclass(frozen=True)
class EventWriteRow:
    event_id: str
    event_date: date
    start_hhmm: str
    end_hhmm: str
    title: str
    location: str
    repeat_rule: str
    reminder_policy: str
    reminder_offset_minutes: int
    alarm_status: str
    source: str
    all_day: bool
    notes: str
    repeat_until: date | None
    excluded_dates: tuple[date, ...]
    original_event_id: str | None
    exception_date: date | None
    revision: int
    updated_at: datetime


def parse_optional_day(raw, field: str) -> date | None:
    if raw is None or raw == "":
        return None
    return parse_iso_date(raw, field)


def parse_excluded_days(raw) -> tuple[date, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list) or len(raw) > 366:
        raise RpcError(422, "INVALID_EXCLUDED_DATES", "excluded_dates invalid")
    days = {parse_iso_date(item, "excluded_dates") for item in raw}
    return tuple(sorted(days))


def parse_event_options(params: dict) -> tuple[str, str, int]:
    repeat_rule = params.get("repeat_rule", "none")
    if repeat_rule not in REPEAT_RULES:
        raise RpcError(422, "INVALID_REPEAT_RULE", "Unsupported repeat_rule")
    policy = params.get("reminder_policy", "notify")
    if policy not in REMINDER_POLICIES:
        raise RpcError(
            422, "INVALID_REMINDER_POLICY", "Unsupported reminder_policy"
        )
    offset = parse_int_bounds(
        params.get("reminder_offset_minutes", 15),
        (0, 1440),
        ("INVALID_REMINDER_OFFSET", "Offset must be 0..1440 minutes"),
    )
    return repeat_rule, policy, offset


def parse_event_window(params: dict) -> tuple[str, str]:
    if params.get("all_day") is True:
        return "00:00", "23:59"
    start_hhmm = parse_hhmm(params.get("start_hhmm"), "start_hhmm")
    end_hhmm = parse_hhmm(params.get("end_hhmm"), "end_hhmm")
    if start_hhmm >= end_hhmm:
        raise RpcError(
            422, "INVALID_TIME_RANGE", "start_hhmm must precede end_hhmm"
        )
    return start_hhmm, end_hhmm


def parse_event_text(params: dict) -> tuple[str, str, str]:
    title = require_text(
        params.get("title"), "INVALID_TITLE", "Event title is required"
    )
    location = params.get("location", "")
    notes = params.get("notes", "")
    if not isinstance(location, str) or not isinstance(notes, str):
        raise RpcError(422, "INVALID_EVENT_TEXT", "location/notes must be text")
    return title, location.strip(), notes.strip()[:4000]


def build_event_write_row(
    params: dict, *, source: str, target_id: str, meta: tuple[int, datetime]
) -> EventWriteRow:
    start_hhmm, end_hhmm = parse_event_window(params)
    title, location, notes = parse_event_text(params)
    repeat_rule, policy, offset = parse_event_options(params)
    event_date = parse_iso_date(params.get("event_date"), "event_date")
    until = parse_optional_day(params.get("repeat_until"), "repeat_until")
    if until is not None and until < event_date:
        raise RpcError(422, "INVALID_REPEAT_UNTIL", "repeat_until before start")
    return EventWriteRow(
        event_id=target_id,
        event_date=event_date,
        start_hhmm=start_hhmm,
        end_hhmm=end_hhmm,
        title=title,
        location=location,
        repeat_rule=repeat_rule,
        reminder_policy=policy,
        reminder_offset_minutes=offset,
        alarm_status="QUEUED" if policy == "alarm" else "NONE",
        source=source,
        all_day=params.get("all_day") is True,
        notes=notes,
        repeat_until=until,
        excluded_dates=parse_excluded_days(params.get("excluded_dates")),
        original_event_id=parse_optional_id(
            params.get("original_event_id"), "original_event_id"
        ),
        exception_date=parse_optional_day(
            params.get("exception_date"), "exception_date"
        ),
        revision=meta[0],
        updated_at=meta[1],
    )


def serialize_event(row, instance_day: date | None = None) -> dict:
    payload = dict(
        event_id=row[0],
        event_date=row[1].isoformat(),
        start_hhmm=row[2],
        end_hhmm=row[3],
        title=row[4],
        location=row[5],
        repeat_rule=row[6],
        reminder_policy=row[7],
        reminder_offset_minutes=row[8],
        alarm_status=row[9],
        source=row[10],
        all_day=bool(row[11]),
        notes=row[12] or "",
        repeat_until=row[13].isoformat() if row[13] else None,
        excluded_dates=[d.isoformat() for d in (row[14] or ())],
        original_event_id=row[15],
        exception_date=row[16].isoformat() if row[16] else None,
        revision=row[17],
        updated_at=row[18].isoformat(),
    )
    if instance_day is not None:
        payload["instance_date"] = instance_day.isoformat()
    return payload


def matches_repeat_rule(rule: str, anchor: date, candidate: date) -> bool:
    if candidate < anchor:
        return False
    if rule == "none":
        return candidate == anchor
    if rule == "daily":
        return True
    if rule == "weekdays":
        return candidate.weekday() < 5
    return candidate.weekday() == anchor.weekday()


def expand_event_row(row, start_day: date, end_day: date) -> list[dict]:
    anchor, rule = row[1], row[6]
    until = row[13]
    last_day = min(end_day, until) if until is not None else end_day
    excluded = set(row[14] or ())
    first_day = max(anchor, start_day)
    span = max(0, (last_day - first_day).days + 1)
    return [
        serialize_event(row, day)
        for offset in range(span)
        for day in [first_day + timedelta(days=offset)]
        if day not in excluded and matches_repeat_rule(rule, anchor, day)
    ]


def annotate_conflicts(instances: list[dict]) -> list[dict]:
    ordered = sorted(
        instances,
        key=lambda item: (
            item["instance_date"],
            not item.get("all_day", False),
            item["start_hhmm"],
            item["end_hhmm"],
            item["event_id"],
        ),
    )
    cur_day = ""
    max_item = None
    for target in ordered:
        target["has_conflict"] = False
        day = target["instance_date"]
        if day != cur_day:
            cur_day = day
            max_item = None
        if target.get("all_day", False):
            continue
        if max_item is not None and target["start_hhmm"] < max_item["end_hhmm"]:
            target["has_conflict"] = True
            max_item["has_conflict"] = True
        if max_item is None or target["end_hhmm"] > max_item["end_hhmm"]:
            max_item = target
    return ordered


async def list_events(ctx, conn, identity, params) -> dict:
    start_day = parse_iso_date(params.get("start_date"), "start_date")
    end_day = parse_iso_date(params.get("end_date"), "end_date")
    if end_day < start_day or (end_day - start_day).days > 62:
        raise RpcError(
            422, "INVALID_DATE_RANGE", "Date range must be 0..62 days"
        )
    cursor = await conn.execute(
        "SELECT "
        + EVENT_COLUMNS
        + " FROM events WHERE namespace = %s AND deleted_at IS NULL"
        + " AND event_date <= %s"
        + " AND (repeat_rule <> 'none' OR event_date >= %s)"
        + " ORDER BY event_date ASC, all_day DESC, start_hhmm ASC, event_id ASC",
        (identity.namespace, end_day, start_day),
    )
    rows = await cursor.fetchall()
    instances = []
    for row in rows:
        instances.extend(expand_event_row(row, start_day, end_day))
    return dict(events=annotate_conflicts(instances))


def row_values(namespace: str, entry: EventWriteRow) -> tuple:
    return (
        namespace,
        entry.event_id, entry.event_date, entry.start_hhmm, entry.end_hhmm,
        entry.title, entry.location, entry.repeat_rule, entry.reminder_policy,
        entry.reminder_offset_minutes, entry.alarm_status, entry.source,
        entry.all_day, entry.notes, entry.repeat_until,
        list(entry.excluded_dates), entry.original_event_id,
        entry.exception_date, entry.revision, entry.updated_at,
    )


async def write_event_row(conn, namespace: str, entry: EventWriteRow) -> dict:
    cursor = await conn.execute(EVENT_UPSERT_SQL, row_values(namespace, entry))
    return serialize_event(await cursor.fetchone())


async def log_event_upsert(conn, namespace: str, snapshot: dict) -> dict:
    await log_upsert(
        conn, namespace=namespace, entity_type="event", snapshot=snapshot
    )
    return snapshot


async def fetch_event_row(conn, *, namespace: str, event_id: str):
    cursor = await conn.execute(EVENT_SELECT_BY_ID, (namespace, event_id))
    return await cursor.fetchone()
