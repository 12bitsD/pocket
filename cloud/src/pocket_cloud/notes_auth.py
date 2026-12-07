from types import MappingProxyType

from .errors import RpcError

PERM_CAPABILITIES = MappingProxyType(
    {
        "read": frozenset({"read"}),
        "append": frozenset({"read", "append"}),
        "propose": frozenset({"read", "propose"}),
        "write": frozenset({"read", "append", "propose", "write"}),
    }
)


def normalize_agent_id(raw: str) -> str:
    clean = str(raw or "").strip().lower()
    if not clean:
        return ""
    return clean if clean.startswith("@") else f"@{clean}"


def is_agent_caller(identity, params: dict | None = None) -> bool:
    if identity.source == "agent" or identity.kind == "agent":
        return True
    if "*" not in identity.scopes:
        return True
    raw_author = (params or dict()).get("author")
    return isinstance(raw_author, str) and raw_author.strip().startswith("@")


def require_owner_auth(identity, params: dict | None = None) -> None:
    if "*" not in identity.scopes or is_agent_caller(identity, params):
        raise RpcError(
            403,
            "FORBIDDEN",
            "Owner authorization required for this action",
            hint="Ask the human owner to perform this action.",
        )


def parse_limit(raw, *, default: int = 50, maximum: int = 200) -> int:
    if raw is None or raw == "":
        return default
    if isinstance(raw, bool):
        raise RpcError(422, "INVALID_LIMIT", "limit must be an integer")
    try:
        val = int(raw)
    except (TypeError, ValueError) as exc:
        raise RpcError(
            422, "INVALID_LIMIT", "limit must be an integer"
        ) from exc
    if val < 1:
        raise RpcError(422, "INVALID_LIMIT", "limit must be >= 1")
    return min(maximum, val)


def _acl_matches_note(rule: dict, note: dict) -> bool:
    scope = rule["scope_kind"]
    val = rule["scope_value"]
    if scope == "all":
        return True
    if scope == "note":
        return val == note["note_id"] or val == note.get("slug")
    if scope == "collection":
        return bool(val) and val == note.get("collection")
    if scope == "tag":
        return val in (note.get("tags") or [])
    return False


async def load_agent_acl_rules(conn, identity) -> list[dict] | None:
    is_agent = identity.kind == "agent" or "*" not in identity.scopes
    if not is_agent:
        return None
    canonical = normalize_agent_id(identity.label)
    bare = canonical.lstrip("@")
    cursor = await conn.execute(
        """
        SELECT scope_kind, scope_value, permission FROM note_acl
        WHERE namespace = %s AND LOWER(agent_id) IN (%s, %s)
        """,
        (identity.namespace, canonical, bare),
    )
    rows = await cursor.fetchall()
    return [
        dict(scope_kind=r[0], scope_value=r[1], permission=r[2]) for r in rows
    ]


def note_allowed_by_rules(
    rules: list[dict] | None, note: dict, required_perm: str
) -> bool:
    if rules is None or not rules:
        return True
    return any(
        _acl_matches_note(rule, note)
        and required_perm in PERM_CAPABILITIES.get(rule["permission"], ())
        for rule in rules
    )


async def check_note_acl(
    conn, identity, note: dict, required_perm: str
) -> None:
    rules = await load_agent_acl_rules(conn, identity)
    if note_allowed_by_rules(rules, note, required_perm):
        return
    raise RpcError(
        403,
        "NOTE_ACL_DENIED",
        f"Agent {identity.label} lacks '{required_perm}' permission",
        hint="Ask the owner to grant access via note.acl.set.",
    )


def enforce_write_policy(
    identity, note: dict, params: dict | None = None
) -> None:
    policy = note.get("write_policy", "direct")
    if policy == "direct":
        return
    if policy == "locked":
        raise RpcError(
            403,
            "DOC_LOCKED",
            "Document write_policy is 'locked'; unlock before editing.",
            hint=(
                "Unlock via note.update_meta(write_policy='direct')"
                " before editing or merging."
            ),
        )
    if policy == "review" and is_agent_caller(identity, params):
        raise RpcError(
            403,
            "DOC_LOCKED",
            "Document write_policy is 'review'; direct agent commits disabled.",
            hint="Re-run with --propose or POST /v1/notes/{ref}/proposals.",
        )
