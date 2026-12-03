"""SMS/email notifications, service contacts and the outbox (demo provider: nothing leaves the machine)."""
from datetime import datetime

from app.services.notify import normalise_phone


def test_phone_numbers_get_a_country_code():
    assert normalise_phone("98765 43210") == "+919876543210"
    assert normalise_phone("098765-43210") == "+919876543210"
    assert normalise_phone("+44 20 7946 0000") == "+442079460000"


def test_seed_has_contacts_and_outbox(client, admin, manager):
    everyone = client.get("/api/contacts", headers=admin).json()
    assert {c["trade"] for c in everyone} >= {"plumber", "electrician", "caretaker"}
    mine = client.get("/api/contacts", headers=manager).json()
    # A warden sees their own hostel's staff plus campus-wide staff, nobody else's.
    assert {c["building_name"] for c in mine} <= {"Aravali Hostel", "Whole campus"}
    assert len(mine) < len(everyone)
    outbox = client.get("/api/notifications", headers=admin).json()
    assert outbox and all(n["status"] == "demo" for n in outbox)


def test_critical_alert_texts_the_warden_automatically(client, admin, manager):
    meter = client.get("/api/meters?q=ARV-F1-E-E", headers=admin).json()[0]
    client.patch("/api/me/notify", json={"phone": "90000 00002", "notify_sms": True, "notify_min_severity": "high"},
                 headers=manager)
    before = len(client.get("/api/notifications", headers=manager).json())
    ts = datetime(2027, 6, 1, 15)
    # Far above the meter's hourly limit: a high-severity threshold alert.
    r = client.post("/api/readings", json={"meter_id": meter["id"], "ts": ts.isoformat(),
                                           "value": meter["threshold_hourly"] * 3}, headers=admin)
    assert any(a["severity"] in ("high", "critical") for a in r.json()["alerts"])
    after = client.get("/api/notifications", headers=manager).json()
    assert len(after) > before
    assert after[0]["channel"] == "sms" and after[0]["automatic"] and "Aravali" in after[0]["message"]


def test_send_alert_to_plumber_acknowledges_it(client, admin, manager):
    alert = next(a for a in client.get("/api/alerts?status=active", headers=manager).json())
    suggestion = client.get(f"/api/alerts/{alert['id']}/contacts", headers=manager).json()
    first = suggestion["contacts"][0]
    assert first["trade"] == suggestion["trade"]
    sent = client.post(f"/api/contacts/{first['id']}/message",
                       json={"channel": "sms", "message": suggestion["message"], "alert_id": alert["id"]},
                       headers=manager).json()
    assert sent["status"] == "demo" and not sent["automatic"]
    updated = next(a for a in client.get("/api/alerts", headers=manager).json() if a["id"] == alert["id"])
    assert updated["status"] in ("acknowledged", "resolved") and first["name"] in updated["note"]


def test_wardens_cannot_touch_other_hostels(client, admin, manager):
    other = next(c for c in client.get("/api/contacts", headers=admin).json() if c["building_name"] == "Nilgiri Hostel")
    assert client.patch(f"/api/contacts/{other['id']}", json={"available": False}, headers=manager).status_code == 403
    new = client.post("/api/contacts", json={"name": "Test Plumber", "trade": "plumber", "phone": "90000 99999"},
                      headers=manager)
    assert new.status_code == 201 and new.json()["building_name"] == "Aravali Hostel"
    assert client.post("/api/contacts", json={"name": "X", "trade": "wizard", "phone": "90000 99999"},
                       headers=admin).status_code == 422
    assert client.get("/api/contacts", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_sms_needs_a_phone_number(client, admin):
    r = client.patch("/api/me/notify", json={"phone": "", "notify_sms": True}, headers=admin)
    assert r.status_code == 422


def test_wardens_do_not_see_messages_sent_to_other_staff(client, manager):
    me = client.get("/api/auth/me", headers=manager).json()
    outbox = client.get("/api/notifications", headers=manager).json()
    assert outbox and all(n["recipient"].startswith(me["name"]) or "(admin)" not in n["recipient"] for n in outbox)
    settings = client.get("/api/me/notify", headers=manager).json()
    assert settings["email"] == me["email"]


def test_language_is_saved_and_used_for_sms(client, admin, manager):
    assert client.patch("/api/me/language", json={"language": "xx"}, headers=manager).status_code == 422
    assert client.patch("/api/me/language", json={"language": "hi"}, headers=manager).json()["language"] == "hi"
    assert client.get("/api/auth/me", headers=manager).json()["language"] == "hi"
    meter = client.get("/api/meters?q=ARV-F1-E-E", headers=admin).json()[0]
    for a in client.get("/api/alerts?status=active", headers=admin).json():  # an open alert would hold back a new one
        if a["meter_id"] == meter["id"]:
            client.patch(f"/api/alerts/{a['id']}", json={"status": "resolved"}, headers=admin)
    r = client.post("/api/readings", json={"meter_id": meter["id"], "ts": datetime(2027, 6, 3, 15).isoformat(),
                                           "value": meter["threshold_hourly"] * 3}, headers=admin)
    assert r.json()["alerts"]
    sms = client.get("/api/notifications", headers=manager).json()[0]
    assert sms["channel"] == "sms" and "सीमा से ज़्यादा" in sms["message"] and "Aravali" in sms["message"]
    client.patch("/api/me/language", json={"language": "en"}, headers=manager)


def test_message_for_service_staff_in_chosen_language(client, manager):
    alert = next(a for a in client.get("/api/alerts?status=active", headers=manager).json())
    tamil = client.get(f"/api/alerts/{alert['id']}/contacts?lang=ta", headers=manager).json()["message"]
    english = client.get(f"/api/alerts/{alert['id']}/contacts", headers=manager).json()["message"]
    assert "மீட்டர்" in tamil and "Meter" in english
