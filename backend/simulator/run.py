"""Live meter simulator.

Logs in as an admin, then every tick posts one simulated hour of readings for every
active meter through the normal API, so simulated data goes through the same
validation, analysis and alerting as real data. Faults that the admin injects from
the Live page, and meters switched off or added, are picked up each tick.

    python -m simulator.run --interval 3
"""
import argparse
import random
import sys
import time
from datetime import datetime, timedelta

import httpx

from .profiles import sample


def load_units(client: httpx.Client) -> dict[int, int]:
    """Occupants per unit, to scale each meter's profile."""
    return {u["id"]: u["occupants"]
            for b in client.get("/api/community").json()
            for f in b["floors"] for u in f["units"]}


def active_meters(client: httpx.Client) -> list[dict]:
    """Meters that are switched on right now; switched-off meters get no readings."""
    return [m for m in client.get("/api/meters").json() if m["active"]]


def main() -> None:
    """Sign in, load the meters, then send one simulated hour of readings per tick until stopped."""
    p = argparse.ArgumentParser(description="Spark Watch live meter simulator")
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--email", default="admin@sparkwatch.dev")
    p.add_argument("--password", default="admin123")
    p.add_argument("--interval", type=float, default=3.0, help="real seconds per simulated hour")
    p.add_argument("--hours", type=int, default=0, help="stop after this many simulated hours (0 = run forever)")
    p.add_argument("--seed", type=int, default=None)
    args = p.parse_args()

    rng = random.Random(args.seed)  # with --seed the same numbers come out every run
    client = httpx.Client(base_url=args.api, timeout=30)
    r = client.post("/api/auth/login", json={"email": args.email, "password": args.password})
    if r.status_code != 200:
        sys.exit(f"Login failed ({r.status_code}): {r.text}")
    client.headers["Authorization"] = f"Bearer {r.json()['token']}"  # send the login token with every later request

    occupants = load_units(client)
    meters = active_meters(client)
    if not meters:
        sys.exit("No meters found. Run the seed script first: python -m app.seed")

    # carry on from the hour after the newest reading in the database, so there are no gaps or duplicates
    sim_ts = datetime.fromisoformat(client.get("/api/readings/latest-ts").json()["ts"]) + timedelta(hours=1)
    print(f"Simulating {len(meters)} meters from {sim_ts:%Y-%m-%d %H:%M}, one hour every {args.interval}s")

    done = 0
    while not args.hours or done < args.hours:  # --hours 0 means run forever
        started = time.monotonic()
        # reload the meter list every tick, so switching a meter off (or adding one) takes effect at once
        meters = active_meters(client)
        if any(m["unit_id"] not in occupants for m in meters):
            occupants = load_units(client)  # a new unit was added since the last tick
        # faults the admin has switched on from the Live page, grouped by meter id
        faults: dict[int, set[str]] = {}
        spike_ids = []
        for f in client.get("/api/sim/faults").json():
            faults.setdefault(f["meter_id"], set()).add(f["kind"])
            if f["kind"] == "spike":
                spike_ids.append(f["id"])

        batch = [
            {"meter_id": m["id"], "ts": sim_ts.isoformat(),
             "value": sample(m["kind"], occupants.get(m["unit_id"], 1), sim_ts, rng, faults.get(m["id"], set()))}
            for m in meters
        ]
        res = client.post("/api/readings/batch", json={"readings": batch, "source": "simulator"})
        if res.status_code >= 400:
            print(f"{sim_ts:%m-%d %H:%M}  error {res.status_code}: {res.text[:200]}")
        else:
            body = res.json()
            flag = f"  {len(body['alerts'])} alert(s)" if body["alerts"] else ""
            active = f"  faults: {sum(len(v) for v in faults.values())}" if faults else ""
            print(f"{sim_ts:%m-%d %H:%M}  {body['accepted']} readings{flag}{active}")
        # A spike is one reading long.
        for fid in spike_ids:
            client.delete(f"/api/sim/faults/{fid}")

        sim_ts += timedelta(hours=1)
        done += 1
        # wait out the rest of the interval, so each tick takes about the same real time
        time.sleep(max(0.0, args.interval - (time.monotonic() - started)))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nSimulator stopped")
