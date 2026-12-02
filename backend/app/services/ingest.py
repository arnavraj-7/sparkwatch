"""One pipeline for every reading, whether typed in, imported from CSV or simulated:
validate -> store -> analyse -> raise alerts -> push to live dashboards.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from .. import config
from ..models import Alert, Meter, Reading
from .analysis import MeterInfo, analyse
from .realtime import hub
from .serialize import alert_dict

HISTORY_DAYS = 7  # how many days of past readings the anomaly checks look at


@dataclass
class IngestResult:
    """What one ingest call produced: stored readings, new alerts and skipped duplicates."""
    readings: list[Reading] = field(default_factory=list)
    alerts: list[Alert] = field(default_factory=list)
    duplicates: list[tuple[int, datetime]] = field(default_factory=list)


def _history(db: Session, meter_id: int, ts: datetime) -> list[tuple[datetime, float]]:
    """This meter's readings from the last HISTORY_DAYS days before `ts`, oldest first.
    Returns a list of (timestamp, value) pairs for the anomaly checks.
    """
    rows = db.execute(
        select(Reading.ts, Reading.value)
        .where(Reading.meter_id == meter_id, Reading.ts >= ts - timedelta(days=HISTORY_DAYS), Reading.ts < ts)
        .order_by(Reading.ts)
    ).all()
    return [(r.ts, r.value) for r in rows]


def _suppressed(db: Session, meter_id: int, kind: str, ts: datetime) -> bool:
    """Skip a repeat: an unresolved alert of this kind exists, or one was raised recently."""
    since = ts - timedelta(hours=config.ALERT_COOLDOWN_HOURS)
    q = select(Alert.id).where(
        Alert.meter_id == meter_id, Alert.kind == kind,
        # same kind still open, OR same kind raised within the cooldown window
        (Alert.status != "resolved") | and_(Alert.ts >= since, Alert.ts <= ts),
    ).limit(1)
    return db.scalar(q) is not None


def ingest(db: Session, items: list[tuple[Meter, datetime, float]], source: str,
           run_analysis: bool = True, publish: bool = True) -> IngestResult:
    """Store readings, run the anomaly checks and save any alerts, then push them to live dashboards.
    `items` is a list of (meter, timestamp, value). Returns an IngestResult.
    """
    result = IngestResult()
    for meter, ts, value in sorted(items, key=lambda x: x[1]):  # oldest first, so each reading sees the ones before it
        ts = ts.replace(tzinfo=None, second=0, microsecond=0)  # round down to the minute so duplicates are easy to spot
        # a reading for this meter and time already exists
        if db.scalar(select(Reading.id).where(Reading.meter_id == meter.id, Reading.ts == ts).limit(1)):
            result.duplicates.append((meter.id, ts))
            continue
        reading = Reading(meter_id=meter.id, ts=ts, value=round(float(value), 4), source=source)
        if run_analysis and meter.active:  # inactive meters still store readings but never raise alerts
            info = MeterInfo(meter.kind, meter.threshold_hourly, meter.threshold_daily)
            for f in analyse(info, ts, reading.value, _history(db, meter.id, ts)):
                if _suppressed(db, meter.id, f.kind, ts):
                    continue
                alert = Alert(meter_id=meter.id, kind=f.kind, severity=f.severity, message=f.message,
                              value=round(f.value, 3), expected=f.expected, ts=ts, status="open")
                db.add(alert)
                db.flush()  # flush gives the alert its id now, before the commit
                result.alerts.append(alert)
        db.add(reading)
        db.flush()
        result.readings.append(reading)
    db.commit()

    if publish:  # only after the commit, so dashboards never see data that was rolled back
        _publish(result, {m.id: m for m, _, _ in items})
    return result


def _publish(result: IngestResult, meters: dict[int, Meter]) -> None:
    """Send the new readings and alerts to connected dashboards over WebSocket."""
    if result.readings:
        items = []
        for r in result.readings:
            m = meters[r.meter_id]
            items.append({
                "meter_id": m.id, "kind": m.kind, "unit_id": m.unit_id,
                "building_id": m.unit.floor.building_id,  # needed so the hub can filter events by who may see them
                "ts": r.ts.isoformat(), "value": r.value,
            })
        hub.publish({"type": "readings", "items": items})
    for a in result.alerts:
        hub.publish({"type": "alert", "alert": alert_dict(a)})
