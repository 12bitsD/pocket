import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.responses import Response
from starlette.types import Scope

IMMUTABLE_CACHE = "public, max-age=31536000, immutable"


class NotesStaticFiles(StaticFiles):
    def file_response(
        self,
        full_path: str | os.PathLike,
        stat_result: os.stat_result,
        scope: Scope,
        status_code: int = 200,
    ) -> Response:
        response = super().file_response(
            full_path, stat_result, scope, status_code
        )
        rel = Path(full_path).relative_to(str(self.directory))
        if rel.parts and rel.parts[0] == "assets":
            response.headers["Cache-Control"] = IMMUTABLE_CACHE
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response


def register_notes_web(app: FastAPI, web_dir: str) -> bool:
    root = Path(web_dir).resolve() if web_dir else None
    if root is None or not (root / "index.html").is_file():
        return False

    @app.get("/notes", include_in_schema=False)
    async def notes_root_redirect():
        return RedirectResponse(url="/notes/", status_code=308)

    app.mount(
        "/notes",
        NotesStaticFiles(directory=str(root), html=True),
        name="notes-web",
    )
    return True
