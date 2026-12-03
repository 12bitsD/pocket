class RpcError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status = status
        self.code = code
        self.message = message


class CliError(Exception):
    pass


# Shared RPC error code for missing/invalid credentials.
ERR_UNAUTHORIZED = "UNAUTHORIZED"
