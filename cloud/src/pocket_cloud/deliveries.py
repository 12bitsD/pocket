from dataclasses import dataclass
from datetime import datetime, timedelta
import hmac
from secrets import token_urlsafe

import httpx
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .crypto import decrypt_secret, encrypt_secret, hash_secret
from .errors import RpcError
from .notes_links_svc import attach_delivery_note
from .todo_svc import bump_todo_sync
from .validators import require_text

BACKOFF_SECONDS = (5, 15, 45, 120, 300)
LEASE_SECONDS = 30
TERMINAL_DELIVERY_STATES = ("CANCELLED", "EXPIRED", "FAILED")
STATUS_COMPLETED = "COMPLETED"


@dataclass(frozen=True)
class ClaimedDelivery:
    delivery_id: str
    namespace: str
    todo_id: str
    agent_id: str
    prompt: str
    scheduled_for: datetime
    expires_at: datetime
    attempt_count: int
    endpoint_url: str
    credential_ciphertext: str
    callback_token_ciphertext: str


def issue_callback_credentials(secret_key: str) -> tuple[str, str, str]:
    raw_token = f"cbk_{token_urlsafe(32)}"
    token_hash = hash_secret(raw_token)
    ciphertext = encrypt_secret(secret_key, raw_token)
    return raw_token, token_hash, ciphertext


def build_webhook_request(
    ctx, claim: ClaimedDelivery
) -> tuple[str, dict, dict]:
    secret_key = ctx.settings.secret_key
    agent_secret = decrypt_secret(secret_key, claim.credential_ciphertext)
    cbk_token = decrypt_secret(secret_key, claim.callback_token_ciphertext)
    url = f"{claim.endpoint_url.rstrip('/')}/webhooks/pocket"
    base_pub = ctx.settings.public_url.rstrip("/")
    cbk_url = f"{base_pub}/v1/deliveries/{claim.delivery_id}/result"
    body = dict(
        delivery_id=claim.delivery_id,
        todo_id=claim.todo_id,
        agent_id=claim.agent_id,
        prompt=claim.prompt,
        scheduled_for=claim.scheduled_for.isoformat(),
        result_callback_url=cbk_url,
        callback_token=cbk_token,
    )
    headers = dict(Authorization=f"Bearer {agent_secret}")
    return url, body, headers


async def post_webhook(ctx, claim: ClaimedDelivery) -> int | None:
    url, body, headers = build_webhook_request(ctx, claim)
    status_code = None
    try:
        resp = await ctx.http_client.post(
            url,
            json=body,
            headers=headers,
            follow_redirects=False,
            timeout=10.0,
        )
        status_code = resp.status_code
    except httpx.HTTPError:
        status_code = None
    return status_code


def classify_failure(
    claim: ClaimedDelivery, http_status: int | None, now: datetime
) -> tuple[str, datetime]:
    retryable = (
        http_status is None
        or http_status == 429
        or 500 <= http_status <= 599
    )
    if not retryable:
        return "FAILED", now
    idx = min(claim.attempt_count - 1, len(BACKOFF_SECONDS) - 1)
    next_at = now + timedelta(seconds=BACKOFF_SECONDS[max(0, idx)])
    expired = now >= claim.expires_at or next_at >= claim.expires_at
    return ("EXPIRED" if expired else "PENDING"), next_at


async def apply_delivery_outcome(
    conn, claim: ClaimedDelivery, outcome: tuple[str, datetime], now: datetime
) -> bool:
    new_status, next_at = outcome
    if new_status == STATUS_COMPLETED:
        cursor = await conn.execute(
            """
            UPDATE deliveries
            SET status = 'COMPLETED',
                lease_until = NULL,
                completed_at = COALESCE(completed_at, %s)
            WHERE namespace = %s AND delivery_id = %s
              AND attempt_count = %s
              AND status NOT IN ('COMPLETED', 'CANCELLED', 'EXPIRED', 'FAILED')
            RETURNING delivery_id
            """,
            (now, claim.namespace, claim.delivery_id, claim.attempt_count),
        )
        return (await cursor.fetchone()) is not None
    cursor = await conn.execute(
        """
        UPDATE deliveries
        SET status = %s, next_attempt_at = %s, lease_until = NULL
        WHERE namespace = %s AND delivery_id = %s
          AND attempt_count = %s
          AND status NOT IN ('COMPLETED', 'CANCELLED', 'EXPIRED', 'FAILED')
        RETURNING delivery_id
        """,
        (
            new_status,
            next_at,
            claim.namespace,
            claim.delivery_id,
            claim.attempt_count,
        ),
    )
    return (await cursor.fetchone()) is not None


async def finalize_delivery(
    ctx, claim: ClaimedDelivery, http_status: int | None
) -> str:
    now = ctx.clock()
    succeeded = http_status in (200, 202)
    outcome = (
        (STATUS_COMPLETED, now)
        if succeeded
        else classify_failure(claim, http_status, now)
    )
    new_status = outcome[0]
    async with ctx.write_tx() as tx:
        changed = await apply_delivery_outcome(tx, claim, outcome, now)
        if changed:
            await bump_todo_sync(
                tx,
                namespace=claim.namespace,
                todo_id=claim.todo_id,
                now=now,
            )
    return new_status


async def dispatch_claimed_delivery(ctx, claim: ClaimedDelivery) -> dict:
    http_status = await post_webhook(ctx, claim)
    status = await finalize_delivery(ctx, claim, http_status)
    return dict(
        delivery_id=claim.delivery_id,
        todo_id=claim.todo_id,
        agent_id=claim.agent_id,
        status=status,
        http_status=http_status,
        attempt_count=claim.attempt_count,
    )


def extract_callback_token(body: dict, authorization: str | None) -> str:
    raw = None
    if authorization and authorization[:7].lower() == "bearer ":
        raw = authorization[7:].strip()
    elif "callback_token" in body:
        raw = body.get("callback_token")
    if not isinstance(raw, str) or not raw.startswith("cbk_"):
        raise RpcError(401, "UNAUTHORIZED", "Valid callback token required")
    return raw


def extract_result_fields(body: dict) -> tuple[str, Jsonb | None]:
    raw_summary = (
        body.get("result_summary")
        if "result_summary" in body
        else body.get("summary")
    )
    summary = require_text(
        raw_summary, "INVALID_SUMMARY", "result_summary is required"
    )
    payload = (
        body.get("result_payload")
        if "result_payload" in body
        else body.get("payload")
    )
    wrapped = Jsonb(payload) if payload is not None else None
    return summary, wrapped


def check_callback_preconditions(
    row: dict | None, supplied_hash: str, now: datetime
) -> RpcError | None:
    if row is None:
        return RpcError(404, "DELIVERY_NOT_FOUND", "Delivery not found")
    if not hmac.compare_digest(supplied_hash, row["callback_token_hash"]):
        return RpcError(401, "UNAUTHORIZED", "Invalid callback token")
    status = row["status"]
    if status in TERMINAL_DELIVERY_STATES:
        msg = "Delivery is " + status.lower()
        return RpcError(409, "DELIVERY_" + status, msg)
    if row["result_summary"] is not None:
        return RpcError(
            409, "DELIVERY_ALREADY_COMPLETED", "Callback token already used"
        )
    if now >= row["expires_at"]:
        return RpcError(409, "DELIVERY_EXPIRED", "Delivery has expired")
    return None


async def _expire_delivery(tx, row, delivery_id, now) -> None:
    await tx.execute(
        """
        UPDATE deliveries SET status = 'EXPIRED', lease_until = NULL
        WHERE delivery_id = %s
        """,
        (delivery_id,),
    )
    await bump_todo_sync(
        tx,
        namespace=row["namespace"],
        todo_id=row["todo_id"],
        now=now,
    )


@dataclass
class DeliveryCompletion:
    delivery_id: str
    summary: str
    payload_json: Jsonb | None
    now: datetime


async def _complete_delivery(tx, row, completion: DeliveryCompletion) -> None:
    await tx.execute(
        """
        UPDATE deliveries SET
            status = 'COMPLETED', lease_until = NULL,
            result_summary = %s, result_payload = %s, completed_at = %s
        WHERE delivery_id = %s AND result_summary IS NULL
        """,
        (
            completion.summary,
            completion.payload_json,
            completion.now,
            completion.delivery_id,
        ),
    )
    await bump_todo_sync(
        tx,
        namespace=row["namespace"],
        todo_id=row["todo_id"],
        now=completion.now,
    )


def _merge_note_into_payload(payload_json, note_id: str | None):
    if note_id is None:
        return payload_json
    if payload_json is None:
        return Jsonb(dict(note_id=note_id))
    if isinstance(payload_json.obj, dict):
        return Jsonb({**payload_json.obj, "note_id": note_id})
    return Jsonb(dict(value=payload_json.obj, note_id=note_id))


async def _fetch_delivery_row(tx, delivery_id: str) -> dict | None:
    async with tx.cursor(row_factory=dict_row) as cur:
        await cur.execute(
            """
            SELECT status, expires_at, callback_token_hash, todo_id,
                   agent_id, namespace, result_summary
            FROM deliveries WHERE delivery_id = %s FOR UPDATE
            """,
            (delivery_id,),
        )
        return await cur.fetchone()


async def record_delivery_result(
    ctx, delivery_id: str, body: dict, authorization: str | None
) -> dict:
    supplied_hash = hash_secret(extract_callback_token(body, authorization))
    summary, payload_json = extract_result_fields(body)
    now = ctx.clock()
    error_to_raise = None
    todo_id = ""
    linked_note_id = None
    async with ctx.write_tx() as tx:
        row = await _fetch_delivery_row(tx, delivery_id)
        error_to_raise = check_callback_preconditions(row, supplied_hash, now)
        if (
            row is not None
            and error_to_raise is not None
            and error_to_raise.code == "DELIVERY_EXPIRED"
            and row["status"] != STATUS_COMPLETED
        ):
            await _expire_delivery(tx, row, delivery_id, now)
        elif error_to_raise is None:
            todo_id = row["todo_id"]
            linked_note_id = await attach_delivery_note(ctx, tx, row, body)
            final_payload = _merge_note_into_payload(
                payload_json, linked_note_id
            )
            await _complete_delivery(
                tx,
                row,
                DeliveryCompletion(delivery_id, summary, final_payload, now),
            )
    if error_to_raise is not None:
        raise error_to_raise
    info = dict(
        delivery_id=delivery_id,
        todo_id=todo_id,
        status=STATUS_COMPLETED,
        result_summary=summary,
    )
    if linked_note_id is not None:
        info["note_id"] = linked_note_id
    return dict(data=info)
