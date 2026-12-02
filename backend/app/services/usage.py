"""Usage aggregation: time series and totals over any part of the campus."""
from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Alert, Meter, Reading

GRANULARITIES = ("hour", "day", "week", "month")


def data_now(db: Session) -> datetime:
    """The 'current time' of the data: the latest reading, or the wall clock if there is none.

    The simulator can run ahead of real time, so dashboards anchor on the data.
    """
    latest = db.scalar(select(func.max(Reading.ts)))
    return latest or datetime.now().replace(minute=0, second=0, microsecond=0)


def bucket(ts: datetime, granularity: str) -> datetime:
    """Round a timestamp down to the start of its hour, day, week (Monday) or month."""
    if granularity == "hour":
        return ts.replace(minute=0, second=0, microsecond=0)
    day = datetime(ts.year, ts.month, ts.day)
    if granularity == "day":
        return day
    if granularity == "week":
        return day - timedelta(days=day.weekday())  # weekday() is 0 for Monday, so this goes back to Monday
    if granularity == "month":
        return datetime(ts.year, ts.month, 1)
    raise ValueError(granularity)


def _next(b: datetime, granularity: str) -> datetime:
    """Start of the bucket that follows `b` (next hour, day, week or month)."""
    if granularity == "hour":
        return b + timedelta(hours=1)
    if granularity == "day":
        return b + timedelta(days=1)
    if granularity == "week":
        return b + timedelta(weeks=1)
    return datetime(b.year + (b.month == 12), b.month % 12 + 1, 1)  # December rolls over to January of the next year


def total(db: Session, meter_ids: list[int], start: datetime, end: datetime) -> float:
    """Sum of all readings of these meters from start (included) to end (excluded)."""
    if not meter_ids:
        return 0.0
    v = db.scalar(select(func.sum(Reading.value)).where(
        Reading.meter_id.in_(meter_ids), Reading.ts >= start, Reading.ts < end))
    return round(float(v or 0.0), 3)


def totals_by_meter(db: Session, meter_ids: list[int], start: datetime, end: datetime) -> dict[int, float]:
    """Total usage per meter between start and end. Returns {meter id: total}."""
    if not meter_ids:
        return {}
    rows = db.execute(
        select(Reading.meter_id, func.sum(Reading.value))
        # SQL does the adding: one row per meter
        .where(Reading.meter_id.in_(meter_ids), Reading.ts >= start, Reading.ts < end)
        .group_by(Reading.meter_id)
    ).all()
    return {mid: float(v or 0) for mid, v in rows}


def series(db: Session, meters: list[Meter], start: datetime, end: datetime, granularity: str) -> list[dict]:
    """Bucketed totals between start and end, with empty buckets filled with 0."""
    ids = [m.id for m in meters]
    sums: dict[datetime, float] = defaultdict(float)
    if ids:
        rows = db.execute(
            select(Reading.ts, Reading.value)
            .where(Reading.meter_id.in_(ids), Reading.ts >= start, Reading.ts < end)
        ).all()
        for ts, value in rows:
            sums[bucket(ts, granularity)] += value
    out = []
    latest = data_now(db) + timedelta(hours=1)  # end of the newest hour we have data for
    b = bucket(start, granularity)
    while b < end:
        nxt = _next(b, granularity)
        point = {"t": b.isoformat(), "value": round(sums.get(b, 0.0), 3)}
        if b < latest < nxt:
            point["partial"] = True  # this period is still in progress
        out.append(point)
        b = nxt
    return out


def daily_totals(db: Session, meter_ids: list[int], start: date, end: date) -> list[tuple[date, float]]:
    """(day, total) for every day in [start, end]."""
    sums: dict[date, float] = defaultdict(float)
    if meter_ids:
        rows = db.execute(
            select(Reading.ts, Reading.value).where(
                Reading.meter_id.in_(meter_ids),
                Reading.ts >= datetime.combine(start, datetime.min.time()),
                Reading.ts < datetime.combine(end + timedelta(days=1), datetime.min.time()),
            )
        ).all()
        for ts, value in rows:
            sums[ts.date()] += value
    days = (end - start).days + 1
    return [(start + timedelta(days=i), round(sums.get(start + timedelta(days=i), 0.0), 3)) for i in range(days)]


def pct_change(current: float, previous: float) -> float | None:
    """Percent change from previous to current, e.g. 12.5 for +12.5%.
    Returns None when there is no previous value to compare with.
    """
    if previous <= 0:
        return None
    return round((current - previous) / previous * 100, 1)


def alert_counts(db: Session, meter_ids: list[int], start: datetime, end: datetime) -> dict[int, int]:
    """Number of alerts per meter raised between start and end. Returns {meter id: count}."""
    if not meter_ids:
        return {}
    rows = db.execute(
        select(Alert.meter_id, func.count())
        .where(Alert.meter_id.in_(meter_ids), Alert.ts >= start, Alert.ts < end)
        .group_by(Alert.meter_id)
    ).all()
    return dict(rows)
