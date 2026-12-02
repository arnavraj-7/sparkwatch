"""Spark Watch API: FastAPI app, WebSocket endpoint and static frontend."""
import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .config import CORS_ORIGINS, FRONTEND_DIST
from .database import SessionLocal, init_db
from .deps import user_from_token
from .routers import alerts, auth, community, readings, sim, usage, users
from .services.realtime import Client, hub


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    hub.bind_loop(asyncio.get_running_loop())
    yield


app = FastAPI(title="Spark Watch API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for r in (auth, users, community, readings, usage, alerts, sim):
    app.include_router(r.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.websocket("/ws")
async def live(ws: WebSocket, token: str = ""):
    db = SessionLocal()
    try:
        user = user_from_token(db, token)
    finally:
        db.close()
    if not user:
        await ws.close(code=4401)
        return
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
        if path.startswith(("api/", "ws")):
            return FileResponse(FRONTEND_DIST / "index.html", status_code=404)
        file = (FRONTEND_DIST / path).resolve()
        if path and file.is_file() and FRONTEND_DIST.resolve() in file.parents:
            return FileResponse(file)
        return FileResponse(FRONTEND_DIST / "index.html")
