"""End-to-end API checks against the seeded demo campus."""
from datetime import datetime, timedelta


def test_login_rejects_bad_password(client):
    r = client.post("/api/auth/login", json={"email": "admin@sparkwatch.dev", "password": "nope"})
    assert r.status_code == 401


def test_requires_login(client):
    assert client.get("/api/usage/summary").status_code == 401


def test_roles_see_their_own_scope(client, admin, manager, resident):
    assert len(client.get("/api/community", headers=admin).json()) == 3
    mine = client.get("/api/community", headers=manager).json()
    assert [b["name"] for b in mine] == ["Aravali Hostel"]
    res = client.get("/api/community", headers=resident).json()
    units = [u for f in res[0]["floors"] for u in f["units"]]
    assert len(units) == 1
    # A resident cannot read another unit's usage.
    other = client.get("/api/usage/series?scope=campus", headers=resident)
    assert other.status_code == 403
    # A manager cannot add buildings.
    assert client.post("/api/buildings", json={"name": "X", "code": "X"}, headers=manager).status_code == 403


def test_summary_and_series(client, admin):
    s = client.get("/api/usage/summary", headers=admin).json()
    assert s["kinds"]["electricity"]["last_7_days"] > 0
    assert s["kinds"]["water"]["meters"] == 18
    series = client.get("/api/usage/series?granularity=day&kind=water", headers=admin).json()
    assert len(series["points"]) >= 29 and series["unit"] == "L"


def test_breakdown_forecast_and_coach(client, admin):
    b = client.get("/api/usage/breakdown?days=7", headers=admin).json()
    assert len(b["items"]) == 3
    f = client.get("/api/usage/forecast", headers=admin).json()
    assert len(f["forecast"]) == 30 and f["next_30_days"] > 0
    tips = client.get("/api/coach/tips", headers=admin).json()
    assert tips["tips"] and tips["standby"]["kwh_per_day"] > 0


def test_crud_and_manual_reading_raises_alert(client, admin):
    b = client.post("/api/buildings", json={"name": "Test Block", "code": "TB"}, headers=admin).json()
    f = client.post("/api/floors", json={"building_id": b["id"], "number": 1, "name": "Ground"}, headers=admin).json()
    u = client.post("/api/units", json={"floor_id": f["id"], "name": "Lab", "occupants": 5}, headers=admin).json()
    m = client.post("/api/meters", json={"unit_id": u["id"], "kind": "electricity", "serial": "TB-LAB-E",
                                         "threshold_hourly": 3}, headers=admin).json()
    ts = datetime(2026, 1, 5, 14)
    r = client.post("/api/readings", json={"meter_id": m["id"], "ts": ts.isoformat(), "value": 4.5}, headers=admin)
    assert r.status_code == 201
    assert [a["kind"] for a in r.json()["alerts"]] == ["threshold"]
    assert r.json()["alerts"][0]["impact"]["cost_inr"] > 0
    dup = client.post("/api/readings", json={"meter_id": m["id"], "ts": ts.isoformat(), "value": 1}, headers=admin)
    assert dup.status_code == 409
    assert client.delete(f"/api/buildings/{b['id']}", headers=admin).status_code == 204


def test_csv_import_reports_bad_rows(client, admin):
    csv_text = ("meter_serial,timestamp,value\n"
                "ARV-F1-E-E,2025-06-01 10:00,4.2\n"
                "NOPE,2025-06-01 10:00,1\n"
                "ARV-F1-E-E,not a date,1\n"
                "ARV-F1-E-E,2025-06-01 11:00,-3\n")
    files = {"file": ("r.csv", csv_text, "text/csv")}
    dry = client.post("/api/readings/csv?dry_run=true", files=files, headers=admin).json()
    assert dry["valid"] == 1 and dry["error_count"] == 3
    r = client.post("/api/readings/csv", files=files, headers=admin).json()
    assert r["accepted"] == 1 and r["error_count"] == 3


def test_alert_workflow_and_evidence(client, admin, manager):
    alerts = client.get("/api/alerts?status=active", headers=manager).json()
    assert alerts, "seed leaves open alerts in Aravali"
    a = alerts[0]
    ev = client.get(f"/api/alerts/{a['id']}/evidence", headers=manager).json()
    assert any(p["flagged"] for p in ev["points"])
    r = client.patch(f"/api/alerts/{a['id']}", json={"status": "acknowledged", "note": "on it"}, headers=manager)
    assert r.json()["status"] == "acknowledged"


def test_issue_is_verified_by_meter_data(client, admin):
    unit_id = client.get("/api/meters?search=ARV-F3-W-E", headers=admin).json()[0]["unit_id"]
    r = client.post("/api/issues", json={"category": "appliance", "description": "Heater sparking",
                                         "unit_id": unit_id}, headers=admin).json()
    assert r["verified"] and r["alert_id"]
    done = client.patch(f"/api/issues/{r['id']}", json={"status": "resolved", "response": "Replaced"},
                        headers=admin).json()
    assert done["status"] == "resolved"


def test_targets_and_reports(client, admin):
    targets = client.get("/api/targets", headers=admin).json()
    assert {t["status"] for t in targets} <= {"on_track", "at_risk", "off_track", "upcoming"}
    today = datetime.now().date()
    t = client.post("/api/targets", json={"name": "Test", "kind": "electricity", "reduction_pct": 5,
                                          "start": str(today), "end": str(today + timedelta(days=29))},
                    headers=admin)
    assert t.status_code == 201 and t.json()["baseline"] > 0
    rep = client.get("/api/reports/monthly", headers=admin).json()
    assert rep["totals"]["electricity"]["usage"] > 0
    csv = client.get("/api/reports/monthly.csv", headers=admin)
    assert csv.text.startswith("building,floor,unit")


def test_status_map_and_health(client, admin):
    m = client.get("/api/status/map", headers=admin).json()
    statuses = {u["status"] for b in m["buildings"] for f in b["floors"] for u in f["units"]}
    assert "red" in statuses
    h = client.get("/api/status/health", headers=admin).json()
    assert h["counts"]["ok"] >= 30


def test_sim_fault_validation(client, admin):
    water = client.get("/api/meters?kind=water", headers=admin).json()[0]
    bad = client.post("/api/sim/faults", json={"meter_id": water["id"], "kind": "night"}, headers=admin)
    assert bad.status_code == 400
    ok = client.post("/api/sim/faults", json={"meter_id": water["id"], "kind": "leak"}, headers=admin).json()
    assert client.delete(f"/api/sim/faults/{ok['id']}", headers=admin).status_code == 204


def test_websocket_requires_token(client):
    from starlette.websockets import WebSocketDisconnect
    import pytest
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws?token=bad") as ws:
            ws.receive_text()


def test_websocket_receives_live_readings(client, admin):
    token = admin["Authorization"].split()[1]
    meter = client.get("/api/meters", headers=admin).json()[0]
    with client.websocket_connect(f"/ws?token={token}") as ws:
        ts = datetime(2027, 3, 1, 10).isoformat()
        client.post("/api/readings/batch", json={"readings": [{"meter_id": meter["id"], "ts": ts, "value": 1.0}],
                                                 "source": "simulator"}, headers=admin)
        msg = ws.receive_json()
        assert msg["type"] == "readings" and msg["items"][0]["meter_id"] == meter["id"]
