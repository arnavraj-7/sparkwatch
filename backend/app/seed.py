"""Demo data: three hostels, 60 days of hourly readings, users, targets and a few past incidents.

    python -m app.seed            # create if empty
    python -m app.seed --reset    # wipe and recreate
"""
import argparse
import os
import random
from datetime import date, datetime, timedelta

from sqlalchemy import insert, select

from simulator.profiles import sample

from .database import Base, SessionLocal, engine, init_db
from .models import Alert, Building, Contact, Floor, Issue, Meter, Reading, Target, Unit, User
from .security import hash_password
from .services import notify
from .services.ingest import ingest

HOSTELS = [("Aravali Hostel", "ARV"), ("Nilgiri Hostel", "NLG"), ("Shivalik Hostel", "SHV")]
FLOORS = 3
WINGS = ("East", "West")
HISTORY_DAYS = 60  # days of past hourly readings to generate
ANALYSE_LAST_HOURS = 36  # only the most recent hours (plus past incidents) go through the slower alert checks

# Recent behaviour per hostel wing, so the eco-challenge leaderboard has a story:
# multiplier applied over the last 7 days (below 1 = the wing started saving).
RECENT_DRIFT = {("SHV", "East"): 0.85, ("ARV", "East"): 0.9, ("NLG", "East"): 0.95,
                ("ARV", "West"): 1.06, ("SHV", "West"): 1.03}

USERS = [  # (name, email, password, role, hostel code). Demo logins only.
    ("Campus Admin", "admin@sparkwatch.dev", "admin123", "admin", None),
    ("Aravali Warden", "manager@sparkwatch.dev", "manager123", "manager", "ARV"),
    ("Nilgiri Warden", "manager.nilgiri@sparkwatch.dev", "manager123", "manager", "NLG"),
    ("Riya (resident)", "resident@sparkwatch.dev", "resident123", "resident", "ARV"),
]

# Sample numbers only (90000 xxxxx). Replace them before switching on a real SMS provider.
# For a live demo, set DEMO_PHONE: the admin, the Aravali warden and the Aravali plumber and
# electrician then use that number instead, so alerts and "send to technician" reach a real phone.
DEMO_PHONE_USERS = {"admin@sparkwatch.dev", "manager@sparkwatch.dev"}
DEMO_PHONE_CONTACTS = {"Ramesh Yadav", "Suresh Kumar"}
ALERT_SETTINGS = {  # email: (phone, sms, email, lowest severity that reaches them, language of their messages)
    "admin@sparkwatch.dev": ("90000 00001", True, True, "critical", "en"),
    "manager@sparkwatch.dev": ("90000 00002", True, False, "high", "en"),
    "manager.nilgiri@sparkwatch.dev": ("90000 00003", True, False, "high", "hi"),
}

CONTACTS = [  # (name, trade, hostel code or None for campus-wide, shift, notes)
    ("Ramesh Yadav", "plumber", "ARV", "8 am - 8 pm", "Keeps spare washers and tap cartridges"),
    ("Suresh Kumar", "electrician", "ARV", "9 am - 6 pm", ""),
    ("Mohan Lal", "caretaker", "ARV", "24 h (night duty from 10 pm)", "Has keys to every common room"),
    ("Imran Khan", "plumber", "NLG", "8 am - 8 pm", ""),
    ("Vikas Singh", "electrician", "NLG", "9 am - 6 pm", "Also handles geysers and water coolers"),
    ("Rajesh Gupta", "caretaker", "NLG", "24 h (night duty from 10 pm)", ""),
    ("Anil Verma", "plumber", "SHV", "8 am - 8 pm", ""),
    ("Deepak Mishra", "electrician", "SHV", "10 am - 7 pm", ""),
    ("Santosh Pal", "caretaker", "SHV", "24 h (night duty from 10 pm)", ""),
    ("Prakash Tiwari", "other", None, "9 am - 5 pm", "Estate maintenance supervisor: call for anything major"),
    ("Sunita Devi", "housekeeping", None, "7 am - 3 pm", "Housekeeping supervisor"),
]


def build_campus(db, rng):
    """Create the hostels, floors, wings and one electricity and one water meter per wing.
    Returns a list of (hostel code, floor number, wing, Unit) so later steps can find a unit.
    """
    units = []
    for name, code in HOSTELS:
        b = Building(name=name, code=code, description=f"{FLOORS}-floor student hostel")
        db.add(b)
        for n in range(1, FLOORS + 1):
            f = Floor(number=n, name=f"Floor {n}")
            b.floors.append(f)
            for wing in WINGS:
                occ = rng.randint(18, 30)
                u = Unit(name=f"{wing} wing", wing=wing, occupants=occ)
                f.units.append(u)
                prefix = f"{code}-F{n}-{wing[0]}"  # meter serial prefix, e.g. "ARV-F1-E"
                # usage limits scale with occupants: 0.4 kWh and 18 L per person per hour, 4 kWh and 100 L per day
                u.meters = [
                    Meter(kind="electricity", serial=f"{prefix}-E",
                          threshold_hourly=round(0.4 * occ, 1), threshold_daily=round(4.0 * occ, 0)),
                    Meter(kind="water", serial=f"{prefix}-W",
                          threshold_hourly=round(18 * occ, 0), threshold_daily=round(100 * occ, 0)),
                ]
                units.append((code, n, wing, u))
    db.commit()
    return units


def run(reset: bool = False, seed: int = 7, quiet: bool = False) -> None:
    """Fill an empty database with the demo data described at the top of this file.
    `reset` wipes everything first; `seed` fixes the random numbers so every run gives the same data.
    """
    log = (lambda *a: None) if quiet else print  # quiet=True (used by the tests) prints nothing
    if reset:
        Base.metadata.drop_all(engine)
    init_db()
    db = SessionLocal()
    if db.scalar(select(Building.id).limit(1)):
        log("Database already has data. Use --reset to start over.")
        return

    rng = random.Random(seed)
    units = build_campus(db, rng)
    by_code = {code: db.scalar(select(Building).where(Building.code == code)) for _, code in HOSTELS}

    now = datetime.now().replace(minute=0, second=0, microsecond=0)  # start of the current hour
    start = now - timedelta(days=HISTORY_DAYS)
    analyse_from = now - timedelta(hours=ANALYSE_LAST_HOURS)

    # Past incidents, replayed through the real analysis pipeline.
    leak_meter = next(u for c, n, w, u in units if (c, n, w) == ("NLG", 2, "West")).meters[1]
    night_meter = next(u for c, n, w, u in units if (c, n, w) == ("SHV", 1, "East")).meters[0]
    spike_meter = next(u for c, n, w, u in units if (c, n, w) == ("ARV", 3, "West")).meters[0]
    # Subtracting now.hour hours takes us back to midnight, so these windows are fixed clock times:
    # the leak runs from 10 pm, 21 days ago, to 8 am, 18 days ago;
    # the night waste runs from 9 pm, 10 days ago, to 6 am the next morning.
    leak_window = (now - timedelta(days=20, hours=now.hour + 2), now - timedelta(days=18, hours=now.hour - 8))
    night_window = (now - timedelta(days=9, hours=now.hour + 3), now - timedelta(days=9, hours=now.hour - 6))
    spike_at = now - timedelta(hours=5)

    def faults_for(meter, ts):
        """The set of faults ("leak", "night", "spike") to add to this meter's reading at time ts."""
        f = set()
        if meter is leak_meter and leak_window[0] <= ts < leak_window[1]:
            f.add("leak")
        if meter is night_meter and night_window[0] <= ts < night_window[1]:
            f.add("night")
        if meter is spike_meter and ts == spike_at:
            f.add("spike")
        return f

    def replay(meter, ts):
        """True if this reading should go through the alert checks: the last ANALYSE_LAST_HOURS,
        the incidents, and the 6 hours before each incident. Everything else is bulk inserted.
        """
        return ts >= analyse_from or faults_for(meter, ts) or (
            meter is leak_meter and leak_window[0] - timedelta(hours=6) <= ts < leak_window[1]) or (
            meter is night_meter and night_window[0] - timedelta(hours=6) <= ts < night_window[1])

    log(f"Generating {HISTORY_DAYS} days of hourly readings for {len(units) * 2} meters...")
    bulk, replayed = [], []  # bulk: plain inserts (fast); replayed: sent through ingest() so alerts are raised
    for code, n, wing, unit in units:
        drift_recent = RECENT_DRIFT.get((code, wing), 1.0)
        for meter in unit.meters:
            ts = start
            while ts < now:
                drift = drift_recent if ts >= now - timedelta(days=7) else 1.0  # drift only in the last week
                value = sample(meter.kind, unit.occupants, ts, rng, faults_for(meter, ts), drift)
                if replay(meter, ts):
                    replayed.append((meter, ts, value))
                else:
                    bulk.append({"meter_id": meter.id, "ts": ts, "value": value, "source": "csv"})
                ts += timedelta(hours=1)
    # insert in chunks of 5000 rows: much faster than one at a time, and keeps each statement a sensible size
    for i in range(0, len(bulk), 5000):
        db.execute(insert(Reading), bulk[i:i + 5000])
    db.commit()

    log(f"Replaying {len(replayed)} readings through the analysis pipeline...")
    ingest(db, replayed, source="simulator", publish=False)  # publish=False: no live dashboards to tell yet

    # Old incidents were dealt with; recent ones stay open for the demo.
    for a in db.scalars(select(Alert).where(Alert.ts < now - timedelta(days=2))):
        a.status = "resolved"
        a.note = "Fixed by maintenance" if a.kind == "leak" else "Warden switched off common-room equipment"

    for name, email, pw, role, code in USERS:
        b = by_code.get(code)
        unit_id = None
        if role == "resident":
            unit_id = next(u.id for c, n, w, u in units if (c, n, w) == ("ARV", 1, "East"))  # the resident's wing
        db.add(User(name=name, email=email, password_hash=hash_password(pw), role=role,
                    building_id=b.id if b else None, unit_id=unit_id))

    month_start = date(now.year, now.month, 1)
    # last day of this month: the day before the 1st of next month (December rolls over to next January)
    month_end = (date(now.year + (now.month == 12), now.month % 12 + 1, 1) - timedelta(days=1))
    from .routers.targets import compute_baseline
    db.flush()  # send the new users to the database now, without committing yet
    db.add(Target(name="Campus electricity -10% this month", kind="electricity", building_id=None,
                  baseline=compute_baseline(db, "electricity", None, month_start, month_end),
                  reduction_pct=10, start=month_start, end=month_end))
    nlg = by_code["NLG"]
    w_start = now.date() - timedelta(days=12)
    w_end = w_start + timedelta(days=29)
    db.add(Target(name="Nilgiri water saving drive", kind="water", building_id=nlg.id,
                  baseline=compute_baseline(db, "water", nlg.id, w_start, w_end),
                  reduction_pct=15, start=w_start, end=w_end))
    db.flush()

    # Two reports from people: one the meters confirm, one they don't (yet).
    resident = db.scalar(select(User).where(User.role == "resident"))
    warden = db.scalar(select(User).where(User.email == "manager@sparkwatch.dev"))
    spike_alert = db.scalar(select(Alert).where(Alert.meter_id == spike_meter.id, Alert.kind == "spike"))
    db.add(Issue(unit_id=spike_meter.unit_id, reported_by=warden.id, category="appliance",
                 description="Burning smell near the 3rd floor pantry; the water heater may be faulty.",
                 alert_id=spike_alert.id if spike_alert else None,
                 evidence=f"Confirmed by meter data: {spike_alert.message}" if spike_alert else ""))
    db.add(Issue(unit_id=resident.unit_id, reported_by=resident.id, category="leak",
                 description="Tap in the East wing washroom keeps dripping.", status="in_progress",
                 response="Plumber booked for tomorrow morning."))

    # Alert channels for staff, the service-contact directory, and a few messages in the outbox.
    demo_phone = os.getenv("DEMO_PHONE", "").strip()
    for email, (phone, sms, mail, level, lang) in ALERT_SETTINGS.items():
        u = db.scalar(select(User).where(User.email == email))
        u.phone, u.notify_sms, u.notify_email, u.notify_min_severity, u.language = phone, sms, mail, level, lang
        if demo_phone and email in DEMO_PHONE_USERS:
            u.phone = demo_phone
    for i, (name, trade, code, shift, notes) in enumerate(CONTACTS):
        # sample phone numbers 90000 10000, 90000 10001, ...; only the estate supervisor (trade "other") gets an email
        phone = demo_phone if demo_phone and name in DEMO_PHONE_CONTACTS else f"90000 1{i:04d}"
        db.add(Contact(name=name, trade=trade, phone=phone, shift=shift, notes=notes,
                       email=f"{name.split()[0].lower()}@example.com" if trade == "other" else None,
                       building_id=by_code[code].id if code else None))
    db.flush()
    # The sample outbox messages are only recorded, never really sent, so a restart does not text anyone.
    real_provider = os.environ.get("SMS_PROVIDER")
    os.environ["SMS_PROVIDER"] = "demo"
    if spike_alert:
        # one automatic alert message to staff and one SMS the warden sent to the hostel electrician
        notify.notify_alert(db, spike_alert)
        electrician = db.scalar(select(Contact).where(Contact.trade == "electrician",
                                                      Contact.building_id == spike_meter.unit.floor.building_id))
        # written in Hindi, as a warden would for hostel staff (the app lets them pick the language)
        notify.deliver(db, "sms", electrician.phone, notify.alert_text(spike_alert, for_contact=True, lang="hi"),
                       recipient=f"{electrician.name} (electrician)", alert_id=spike_alert.id,
                       contact_id=electrician.id, sent_by=warden.id, building_id=electrician.building_id)
    if real_provider is None:
        os.environ.pop("SMS_PROVIDER", None)
    else:
        os.environ["SMS_PROVIDER"] = real_provider
    db.commit()

    open_alerts = db.scalar(select(Alert.id).where(Alert.status == "open").limit(1))
    log("Done.")
    log(f"  Buildings: {len(HOSTELS)}, units: {len(units)}, meters: {len(units) * 2}, readings: {len(bulk) + len(replayed)}")
    log(f"  Open alerts: {'yes' if open_alerts else 'none'}")
    log("  Logins:")
    for name, email, pw, role, _ in USERS:
        log(f"    {role:9} {email:32} {pw}")


def main():
    """Command-line entry point: read --reset and --seed, then run the seed."""
    p = argparse.ArgumentParser()
    p.add_argument("--reset", action="store_true", help="delete all data first")
    p.add_argument("--seed", type=int, default=7)
    args = p.parse_args()
    run(args.reset, args.seed)


if __name__ == "__main__":
    main()
