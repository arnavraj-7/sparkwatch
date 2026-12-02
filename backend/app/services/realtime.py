"""WebSocket hub: pushes new readings and alerts to connected dashboards.

Routes run in a thread pool, so `publish` is thread-safe: it schedules the send on
the server's event loop. Each client only receives events for data it may see.
"""
import asyncio
from dataclasses import dataclass

from fastapi import WebSocket


@dataclass
class Client:
    """One connected dashboard and the scope of the user who opened it."""
    role: str
    building_id: int | None
    unit_id: int | None

    def can_see(self, building_id: int | None, unit_id: int | None) -> bool:
        """True if this user may see data from that building or unit.
        Admins see everything, wardens (managers) see their building, residents see their own unit.
        """
        if self.role == "admin":
            return True
        if self.role == "manager":
            return building_id == self.building_id
        return unit_id == self.unit_id


class Hub:
    """Keeps the list of open WebSocket connections and sends events to them."""
    def __init__(self) -> None:
        """Start with no clients and no event loop; the loop is set at start-up."""
        self.clients: dict[WebSocket, Client] = {}
        self.loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        """Remember the server's event loop so other threads can schedule sends on it."""
        self.loop = loop

    async def connect(self, ws: WebSocket, client: Client) -> None:
        """Accept a new WebSocket and remember who it belongs to."""
        await ws.accept()
        self.clients[ws] = client

    def disconnect(self, ws: WebSocket) -> None:
        """Forget a closed WebSocket. Safe to call twice."""
        self.clients.pop(ws, None)

    def publish(self, event: dict) -> None:
        """Queue an event to be sent to every client that may see it. Returns at once.
        Works from both the event loop and worker threads.
        """
        if not self.clients or self.loop is None or self.loop.is_closed():
            return  # nobody listening, or the server is shutting down
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None  # we are in a worker thread, not on any event loop
        if running is self.loop:
            self.loop.create_task(self._send(event))  # already on the server loop: just schedule the send
        else:
            # from another thread: hand the coroutine to the server loop safely
            asyncio.run_coroutine_threadsafe(self._send(event), self.loop)

    async def _send(self, event: dict) -> None:
        """Send the event to each client, filtered to what that client may see."""
        for ws, client in list(self.clients.items()):  # copy, because disconnect() may change the dict while we loop
            payload = _filter(event, client)
            if payload is None:
                continue
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(ws)  # the browser went away; drop this client


def _filter(event: dict, client: Client) -> dict | None:
    """Return the part of the event this client may see, or None if nothing is left."""
    if event["type"] == "readings":
        # keep only the readings from this client's building or unit
        items = [r for r in event["items"] if client.can_see(r["building_id"], r["unit_id"])]
        return {**event, "items": items} if items else None
    if event["type"] == "alert":
        a = event["alert"]
        return event if client.can_see(a["building_id"], a["unit_id"]) else None
    if event["type"] == "issue":
        i = event["issue"]
        return event if client.can_see(i["building_id"], i["unit_id"]) else None
    return event  # other event types are not scoped and go to everyone


hub = Hub()  # one shared hub for the whole app
