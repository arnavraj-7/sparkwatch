"""Runs the meter simulator inside the server, so an admin can start and stop it from the Live page
instead of opening a terminal.

The loop is the same one as `python -m simulator.run` (simulator/run.py): every tick it posts one
simulated hour of readings for every meter to this server's own API, so the readings go through the
normal validation, detectors, alerts, live updates and SMS. It runs in a background thread; only one
copy runs at a time, and it stops when the server stops.
"""
import os
import threading
from datetime import datetime

import httpx

from ..security import create_token

_lock = threading.Lock()
_state: dict = {"thread": None, "stop": None, "interval": None, "started_at": None,
                "hours_sent": 0, "last_hour": None, "last_error": None}


def api_base() -> str:
    """Where the server can reach itself: SIM_API if set, otherwise this machine on PORT (default 8000)."""
    return os.getenv("SIM_API") or f"http://127.0.0.1:{os.getenv('PORT', '8000')}"


class _FreshToken(httpx.Auth):
    """Signs every request with a new admin token, so a long run never hits the 12-hour token expiry."""

    def __init__(self, user_id: int):
        self.user_id = user_id

    def auth_flow(self, request):
        request.headers["Authorization"] = f"Bearer {create_token(self.user_id, 'admin')}"
        yield request


def running() -> bool:
    t = _state["thread"]
    return bool(t and t.is_alive())


def status() -> dict:
    """What the Live page shows: running or not, speed, how many hours were sent and the last one."""
    last = _state["last_hour"]
    return {"running": running(), "interval": _state["interval"],
            "started_at": _state["started_at"].isoformat() if _state["started_at"] else None,
            "hours_sent": _state["hours_sent"], "last_hour": last.isoformat() if last else None,
            "last_error": _state["last_error"]}


def _on_tick(info: dict) -> None:
    """Called once per simulated hour by the loop: remember how far it got."""
    _state["last_hour"] = info["sim_ts"]
    if "error" in info:
        _state["last_error"] = info["error"]
    else:
        _state["hours_sent"] += 1
        _state["last_error"] = None


def _work(user_id: int, interval: float, stop: threading.Event) -> None:
    from simulator.run import run  # the backend folder is the working directory, next to app/
    try:
        with httpx.Client(base_url=api_base(), timeout=30, auth=_FreshToken(user_id)) as client:
            run(client, interval, stop=stop, on_tick=_on_tick)
    except Exception as e:  # server unreachable, no meters...: show it on the Live page
        _state["last_error"] = str(e)[:300]


def start(user_id: int, interval: float) -> dict:
    """Start the simulator (admin). If it is already running at another speed, restart it at the new one."""
    if running():
        if _state["interval"] == interval:
            return status()
        stop()
    with _lock:
        stop = threading.Event()
        _state.update(stop=stop, interval=interval, started_at=datetime.now(), hours_sent=0, last_error=None)
        t = threading.Thread(target=_work, args=(user_id, interval, stop), daemon=True, name="simulator")
        _state["thread"] = t
        t.start()
    return status()


def stop() -> dict:
    """Ask the simulator to stop; it finishes the hour it is sending and exits."""
    with _lock:
        if _state["stop"]:
            _state["stop"].set()
        t = _state["thread"]
    if t:
        t.join(timeout=10)
    return status()
