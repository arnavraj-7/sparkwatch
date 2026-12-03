"""Built-in simulator: the loop the Live page's Start button runs, and who may control it."""
import random

from simulator.run import run


def test_simulator_loop_sends_readings(client, admin):
    before = client.get("/api/readings/latest-ts", headers=admin).json()["ts"]
    client.headers.update(admin)  # TestClient is an httpx client, so the loop can use it directly
    try:
        ticks = []
        run(client, interval=0, hours=2, rng=random.Random(1), on_tick=ticks.append)
    finally:
        del client.headers["Authorization"]
    assert len(ticks) == 2
    assert all("error" not in t and t["accepted"] > 0 for t in ticks)
    assert client.get("/api/readings/latest-ts", headers=admin).json()["ts"] > before


def test_only_admin_controls_simulator(client, admin, manager, resident):
    assert client.get("/api/sim/status", headers=admin).json()["running"] is False
    for who in (manager, resident):
        assert client.get("/api/sim/status", headers=who).status_code == 403
        assert client.post("/api/sim/start", json={"interval": 5}, headers=who).status_code == 403
        assert client.post("/api/sim/stop", headers=who).status_code == 403
    assert client.post("/api/sim/start", json={"interval": 0.1}, headers=admin).status_code == 422  # too fast
