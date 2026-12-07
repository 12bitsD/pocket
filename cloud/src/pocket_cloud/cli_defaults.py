from pathlib import Path

# Overwritten at build/package time by scripts/build-pocket-cli.py --url ...
BAKED_SERVER_URL = ""
FALLBACK_LOCAL_URL = "http://127.0.0.1:8787"
DEFAULT_CONFIG_SUBPATH = Path(".config") / "pocket" / "config.json"
