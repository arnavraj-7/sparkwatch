"""Anomaly detection rules, tested on hand-made histories."""
import random
from datetime import datetime, timedelta

from app.services.analysis import MeterInfo, analyse, check_leak, check_night, check_spike, check_threshold
from simulator.profiles import sample

START = datetime(2026, 11, 1)


def history(kind, days=7, occupants=24, faults=frozenset(), seed=1):
    rng = random.Random(seed)
    out, ts = [], START
    while ts < START + timedelta(days=days):
        out.append((ts, sample(kind, occupants, ts, rng, faults)))
        ts += timedelta(hours=1)
    return out


def kinds(findings):
    return sorted(f.kind for f in findings)


def test_normal_week_raises_nothing():
    elec = MeterInfo("electricity", threshold_hourly=9.6, threshold_daily=96)
    water = MeterInfo("water", threshold_hourly=432, threshold_daily=2400)
    for meter, kind in ((elec, "electricity"), (water, "water")):
        h = history(kind, days=10, seed=3)
        noisy = [f for i in range(7 * 24, len(h)) for f in analyse(meter, h[i][0], h[i][1], h[:i])]
        assert noisy == [], [f.message for f in noisy]


def test_hourly_threshold():
    m = MeterInfo("electricity", threshold_hourly=5)
    found = check_threshold(m, START, 8, [])
    assert kinds(found) == ["threshold"] and found[0].severity == "high"


def test_daily_threshold_fires_once_when_crossed():
    m = MeterInfo("electricity", threshold_daily=10)
    h = [(START + timedelta(hours=i), 3.0) for i in range(3)]  # 9 kWh so far today
    assert kinds(check_threshold(m, START + timedelta(hours=3), 2.0, h)) == ["threshold"]
    h.append((START + timedelta(hours=3), 2.0))                 # already over: no repeat
    assert check_threshold(m, START + timedelta(hours=4), 2.0, h) == []


def test_spike_compares_with_same_hour():
    m = MeterInfo("electricity")
    h = history("electricity")
    ts = START + timedelta(days=7, hours=20)
    assert check_spike(m, ts, 30.0, h)[0].kind == "spike"
    # Evening peak at the normal level is not a spike, even though it is far above the daily mean.
    assert check_spike(m, ts, 5.5, h) == []


def test_night_usage():
    m = MeterInfo("electricity")
    h = history("electricity")
    ts = START + timedelta(days=7, hours=2)
    assert kinds(check_night(m, ts, 7.0, h)) == ["night"]
    assert check_night(m, ts, 2.0, h) == []
    assert check_night(m, ts.replace(hour=14), 7.0, h) == []  # daytime is not 'night'


def test_leak_needs_continuous_night_flow():
    m = MeterInfo("water")
    h = history("water")
    leak_start = START + timedelta(days=7)
    h_leak = list(h)
    for i in range(3):
        h_leak.append((leak_start + timedelta(hours=i), 50.0))
    found = check_leak(m, leak_start + timedelta(hours=3), 50.0, h_leak)
    assert kinds(found) == ["leak"] and found[0].severity == "critical"
    # One dry hour in between means it is not a leak.
    h_leak[-2] = (h_leak[-2][0], 2.0)
    assert check_leak(m, leak_start + timedelta(hours=3), 50.0, h_leak) == []


def test_night_finding_replaces_spike():
    m = MeterInfo("electricity")
    h = history("electricity")
    found = analyse(m, START + timedelta(days=7, hours=1), 9.0, h)
    assert "night" in kinds(found) and "spike" not in kinds(found)
