"""WebSocket hub: pushes new readings and alerts to connected dashboards.

Routes run in a thread pool, so `publish` is thread-safe: it schedules the send on
the server's event loop. Each client only receives events for data it may see.
"""
import asyncio
from dataclasses import dataclass

from fastapi import WebSocket


@dataclass
class Client:
    role: str
    building_id: int | None
    unit_id: int | None

    def can_see(self, building_id: int | None, unit_id: int | None) -> bool:
        if self.role == "admin":
            return True
        if self.role == "manager":
            return building_id == self.building_id
        return unit_id == self.unit_id


class Hub:
    def __init__(self) -> None:
        self.clients: dict[WebSocket, Client] = {}
        self.loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop

    async def connect(self, ws: WebSocket, client: Client) -> None:
        await ws.accept()
        self.clients[ws] = client

    def disconnect(self, ws: WebSocket) -> None:
        self.clients.pop(ws, None)

    def publish(self, event: dict) -> None:
        if not self.clients or self.loop is None or self.loop.is_closed():
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is self.loop:
            self.loop.create_task(self._send(event))
        else:
            asyncio.run_coroutine_threadsafe(self._send(event), self.loop)

    async def _send(self, event: dict) -> None:
        for ws, client in list(self.clients.items()):
            payload = _filter(event, client)
            if payload is None:
                continue
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(ws)


def _filter(event: dict, client: Client) -> dict | None:
    if event["type"] == "readings":
        items = [r for r in event["items"] if client.can_see(r["building_id"], r["unit_id"])]
        return {**event, "items": items} if items else None
    if event["type"] == "alert":
        a = event["alert"]
        return event if client.can_see(a["building_id"], a["unit_id"]) else None
    if event["type"] == "issue":
        i = event["issue"]
        return event if client.can_see(i["building_id"], i["unit_id"]) else None
    return event


hub = Hub()
