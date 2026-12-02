"""Anomaly detection for one new reading.

Pure functions: they take the reading plus the meter's recent history and return
findings, so they are easy to test without a database. `ingest.py` turns findings
into stored alerts.

Checks
  threshold  hourly or daily usage above the limit an admin set on the meter
  spike      reading far above what this meter normally uses at this hour (z-score)
  night      electricity used at night well above the meter's normal night level
  leak       water flowing continuously through the night
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median

import numpy as np

from .. import config
from ..models import UNIT_OF


@dataclass
class Finding:
    """One problem found in a reading: what kind, how serious, a message, and the expected value."""
    kind: str
    severity: str
    message: str
    value: float
    expected: float | None = None


@dataclass
class MeterInfo:
    """The few meter settings the checks need, copied from the database row."""
    kind: str                       # electricity | water
    threshold_hourly: float | None = None
    threshold_daily: float | None = None


def _fmt(v: float) -> str:
    """Format a number for messages: one decimal for small values, none for large ones."""
    return f"{v:,.1f}" if v < 100 else f"{v:,.0f}"


def is_night(ts: datetime) -> bool:
    """True if the timestamp falls in the night hours set in config (midnight to 5 AM)."""
    return ts.hour in config.NIGHT_HOURS


def check_threshold(meter: MeterInfo, ts: datetime, value: float,
                    history: list[tuple[datetime, float]]) -> list[Finding]:
    """Compare the reading with the hourly and daily limits an admin set on the meter.
    Returns a list of findings (empty if no limit was crossed).
    """
    unit = UNIT_OF[meter.kind]
    out = []
    if meter.threshold_hourly and value > meter.threshold_hourly:
        ratio = value / meter.threshold_hourly
        out.append(Finding(
            "threshold", "high" if ratio >= 1.5 else "medium",  # 50% or more over the limit counts as high
            f"Hourly usage {_fmt(value)} {unit} is above the {_fmt(meter.threshold_hourly)} {unit} limit",
            value, meter.threshold_hourly,
        ))
    if meter.threshold_daily:
        # usage earlier today, before this reading
        before = sum(v for t, v in history if t.date() == ts.date() and t < ts)
        total = before + value
        # Alert once, on the reading that crosses the daily limit.
        if before <= meter.threshold_daily < total:
            out.append(Finding(
                "threshold", "high",
                f"Today's usage reached {_fmt(total)} {unit}, above the daily limit of "
                f"{_fmt(meter.threshold_daily)} {unit}",
                total, meter.threshold_daily,
            ))
    return out


def check_spike(meter: MeterInfo, ts: datetime, value: float,
                history: list[tuple[datetime, float]]) -> list[Finding]:
    """Compare with the same hour on previous days, so normal daily peaks
    (morning showers, evening lights) are not mistaken for spikes."""
    since = ts - timedelta(days=config.SPIKE_LOOKBACK_DAYS)
    same_hour = [v for t, v in history if t >= since and t.hour == ts.hour]
    if len(same_hour) < 3:  # too little history to judge what is normal
        return []
    base = median(same_hour)  # median ignores one-off odd readings
    # never divide by a tiny spread: use at least 15% of the baseline
    spread = max(float(np.std(same_hour)), 0.15 * base, 1e-6)
    z = (value - base) / spread  # z-score: how many spreads above normal this reading is
    # must be both statistically unusual and a big jump in size
    if z < config.SPIKE_Z or value < config.SPIKE_MIN_RATIO * base:
        return []
    unit = UNIT_OF[meter.kind]
    return [Finding(
        "spike", "critical" if value >= 5 * base else "high",
        f"Sudden spike: {_fmt(value)} {unit} at {ts:%H:%M}, {value / base:.1f}x the usual "
        f"{_fmt(base)} {unit} for this hour",
        value, round(base, 3),
    )]


def _night_values(ts: datetime, history: list[tuple[datetime, float]]) -> list[float]:
    """Readings from the night hours of the last few days, used as the normal night level."""
    since = ts - timedelta(days=config.NIGHT_LOOKBACK_DAYS)
    return [v for t, v in history if t >= since and is_night(t)]


def check_night(meter: MeterInfo, ts: datetime, value: float,
                history: list[tuple[datetime, float]]) -> list[Finding]:
    """Electricity only: flag a night reading that is several times the meter's normal night level.
    Returns a list with at most one finding.
    """
    if meter.kind != "electricity" or not is_night(ts):
        return []
    night = _night_values(ts, history)
    if len(night) < 5:  # need a few nights of history first
        return []
    baseline = median(night)
    if baseline <= 0 or value < config.NIGHT_RATIO * baseline:  # must be NIGHT_RATIO times the normal night level
        return []
    ratio = value / baseline
    return [Finding(
        "night", "high" if ratio >= 4 else "medium",
        f"Night-time usage of {_fmt(value)} kWh at {ts:%H:%M} is {ratio:.1f}x this meter's normal "
        f"night level ({_fmt(baseline)} kWh). Lights or appliances may have been left on.",
        value, round(baseline, 3),
    )]


def check_leak(meter: MeterInfo, ts: datetime, value: float,
               history: list[tuple[datetime, float]]) -> list[Finding]:
    """Water only: flag water that keeps flowing for several night hours in a row.
    Returns a list with at most one finding.
    """
    if meter.kind != "water" or not is_night(ts):
        return []
    since = ts - timedelta(hours=config.LEAK_HOURS - 1)
    # the last LEAK_HOURS night readings, including this one
    recent = [v for t, v in history if t >= since and is_night(t)] + [value]
    if len(recent) < config.LEAK_HOURS:
        return []
    night = _night_values(ts, history)
    baseline = median(night) if len(night) >= 5 else 0.0
    # flow must stay above a fixed minimum and above 3x the normal night level
    floor = max(config.LEAK_MIN_FLOW, 3 * baseline)
    lowest = min(recent)
    if lowest < floor:  # flow dropped at some point, so the tap was closed: not a leak
        return []
    return [Finding(
        "leak", "critical",
        f"Water has flowed non-stop for {len(recent)} night hours (never below {_fmt(lowest)} L/h; "
        f"normal night level is {_fmt(baseline)} L/h). Possible leak.",
        value, round(baseline, 3),
    )]


def analyse(meter: MeterInfo, ts: datetime, value: float,
            history: list[tuple[datetime, float]]) -> list[Finding]:
    """Run every check. `history` is this meter's earlier readings, oldest first."""
    findings = check_threshold(meter, ts, value, history)
    specific = check_night(meter, ts, value, history) + check_leak(meter, ts, value, history)
    # A night or leak finding already explains an unusual reading; don't also call it a spike.
    findings += specific or check_spike(meter, ts, value, history)
    return findings
