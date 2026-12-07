class RpcError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        hint: str | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.hint = hint


class CliError(Exception):
    pass


# Shared RPC error code for missing/invalid credentials.
ERR_UNAUTHORIZED = "UNAUTHORIZED"
