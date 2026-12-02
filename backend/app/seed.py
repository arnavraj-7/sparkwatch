"""Demo data: three hostels, 60 days of hourly readings, users, targets and a few past incidents.

    python -m app.seed            # create if empty
    python -m app.seed --reset    # wipe and recreate
"""
import argparse
import random
from datetime import datetime, timedelta

from sqlalchemy import insert, select

from simulator.profiles import sample

from .database import Base, SessionLocal, engine, init_db
from .models import Alert, Building, Floor, Meter, Reading, Unit, User
from .security import hash_password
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
