"""Spark Watch API: FastAPI app, WebSocket endpoint and static frontend."""
import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .config import CORS_ORIGINS, FRONTEND_DIST
from .database import SessionLocal, init_db
from .deps import user_from_token
from .routers import ai, alerts, auth, coach, community, insights, issues, notify, readings, sim, targets, usage, users
from .services import notify as notifier
from .services import simulator
from .services.realtime import Client, hub


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Startup work before the server takes requests: create tables and give the live hub the event loop.
    Code after `yield` runs at shutdown.
    """
    init_db()
    hub.bind_loop(asyncio.get_running_loop())  # so request worker threads can send live events on this loop
    yield
    simulator.stop()  # stop the built-in meter simulator if the Live page started it


app = FastAPI(title="Spark Watch API", version="1.0.0", lifespan=lifespan)
# CORS: allow the frontend on another address (the Vite dev server) to call this API from the browser
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

# Register every group of API routes (each router file adds its own /api/... paths).
for r in (auth, users, community, readings, usage, alerts, targets, insights, sim, issues, coach, notify, ai):
    app.include_router(r.router)

notifier.install()  # new high/critical alerts are sent by SMS/email to wardens and admins


@app.get("/api/health")
def health():
    """Simple check that the server is running (used by Docker and uptime monitors)."""
    return {"status": "ok"}


@app.websocket("/ws")
async def live(ws: WebSocket, token: str = ""):
    """Live updates channel. The browser connects with its login token in the URL and then
    receives new readings and alerts, filtered to what that user is allowed to see.
    """
    # browsers cannot set headers on a WebSocket, so the token comes as a ?token=... query parameter
    db = SessionLocal()
    try:
        user = user_from_token(db, token)
    finally:
        db.close()
    if not user:
        await ws.close(code=4401)  # custom close code meaning "not signed in" (like HTTP 401)
        return
    # the hub remembers role, building and unit so it only sends this user events from their own scope
    await hub.connect(ws, Client(user.role, user.building_id, user.unit_id))
    try:
        while True:
            await ws.receive_text()  # keep-alive pings from the browser
    except WebSocketDisconnect:
        hub.disconnect(ws)


# Serve the built React app (production / Docker). In development Vite serves it.
if FRONTEND_DIST.is_dir():
    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        """Return a frontend file if it exists, otherwise index.html so React can handle the page address."""
        if path.startswith(("api/", "ws")):  # an unknown API path should give 404, not the web page
            return FileResponse(FRONTEND_DIST / "index.html", status_code=404)
        file = (FRONTEND_DIST / path).resolve()
        # the parents check blocks paths like ../../secret that try to escape the dist folder
        if path and file.is_file() and FRONTEND_DIST.resolve() in file.parents:
            return FileResponse(file)
        return FileResponse(FRONTEND_DIST / "index.html")
