import re

from .errors import RpcError

DEFAULT_NAMESPACE = "default"
NAMESPACE_PATTERN = re.compile(r"[a-z0-9][a-z0-9_-]{0,31}")
VALID_SOURCES = ("local", "web", "agent")


def normalize_namespace(raw) -> str:
    if raw is None:
        return DEFAULT_NAMESPACE
    if not isinstance(raw, str):
        raise RpcError(
            422, "INVALID_NAMESPACE", "namespace must be a string"
        )
    value = raw.strip().lower()
    if not NAMESPACE_PATTERN.fullmatch(value):
        raise RpcError(
            422,
            "INVALID_NAMESPACE",
            "namespace must be 1-32 chars, start with a lowercase letter or"
            " digit, followed by lowercase letters, digits, '_' or '-'",
        )
    return value
