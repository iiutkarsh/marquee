from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse

from app.api_holders.router import api_router
from app.api_holders.routers.auth import oauth_callback_router
from app.config import settings
from app.database.session import create_db_and_tables, get_session
from app.service.event import seed_events_if_empty

BASE_DIR = Path(__file__).resolve().parent


def _resolve_frontend_dist() -> Path | None:
    for candidate in (BASE_DIR / "static", BASE_DIR.parent / "dist"):
        if (candidate / "index.html").is_file():
            return candidate.resolve()
    return None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.database_url and not os.getenv("PYTEST_CURRENT_TEST"):
        create_db_and_tables()
        db = get_session()
        try:
            seed_events_if_empty(db)
        finally:
            db.close()
    yield


app = FastAPI(
    title="Marquee Event Ticket Booking API",
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = sorted(
    {
        settings.app_url,
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    }
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)
app.include_router(oauth_callback_router)


@app.get("/", include_in_schema=False)
@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend_spa(full_path: str = ""):
    if full_path == "api" or full_path.startswith("api/") or full_path == "auth" or full_path.startswith("auth/"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

    dist_dir = _resolve_frontend_dist()
    if dist_dir is None:
        return HTMLResponse(
            content="""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Marquee FastAPI Backend</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 48px 20px; }
      .card { max-width: 640px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
      h1 { margin: 0 0 8px; font-size: 24px; }
      p { color: #475569; line-height: 1.6; }
      pre { background: #0f172a; color: #f8fafc; padding: 14px 16px; border-radius: 8px; overflow-x: auto; font-size: 13px; }
      .links { display: flex; gap: 12px; margin-top: 20px; flex-wrap: wrap; }
      a { display: inline-block; padding: 10px 16px; border-radius: 8px; font-weight: 600; font-size: 14px; text-decoration: none; }
      .primary { background: #2563eb; color: #fff; }
      .secondary { border: 1px solid #cbd5e1; color: #0f172a; background: #fff; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Marquee FastAPI Backend is Running</h1>
      <p>The REST API is live, but the React frontend bundle (<code>dist/</code>) has not been built yet. Build the frontend once from the project root so <strong>http://127.0.0.1:8000/</strong> serves the Home, Registration, and Booking UI directly:</p>
      <pre>cd ..
npm install
npm run build</pre>
      <p>Then refresh this page, or run Vite in dev mode alongside FastAPI:</p>
      <pre>VITE_API_PROXY=http://127.0.0.1:8000 npx vite --port 5173</pre>
      <div class="links">
        <a class="primary" href="/docs">Open API Docs (/docs)</a>
        <a class="secondary" href="/api/events">View Events JSON</a>
      </div>
    </div>
  </body>
</html>""",
            status_code=200,
        )

    if full_path:
        candidate = (dist_dir / full_path).resolve()
        if candidate.is_relative_to(dist_dir) and candidate.is_file():
            return FileResponse(candidate)

    return FileResponse(dist_dir / "index.html")
