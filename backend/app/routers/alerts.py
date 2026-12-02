"""Alert inbox: list, acknowledge, resolve."""
from datetime import timedelta
from statistics import median

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from ..database import get_db
from ..deps import current_user, staff_only
from ..models import Alert, Building, Floor, Meter, Reading, Unit, User
from ..schemas import AlertUpdate
from ..services.realtime import hub
from ..services.serialize import alert_dict

router = APIRouter(prefix="/api/alerts", tags=["alerts"])

SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}  # most serious first, for sorting


def _scoped(q, user: User):
    """Join an alert query to its meter, unit, floor and building, and limit it to what the user
    may see: a manager (warden) sees their own building, a resident their own unit, an admin everything.
    """
    # join along alert -> meter -> unit -> floor -> building, so we can filter on any of them
    q = q.join(Meter, Alert.meter_id == Meter.id).join(Unit, Meter.unit_id == Unit.id) \
        .join(Floor, Unit.floor_id == Floor.id).join(Building, Floor.building_id == Building.id)
    if user.role == "manager":
        q = q.where(Building.id == user.building_id)
    elif user.role == "resident":
        q = q.where(Unit.id == user.unit_id)
    return q


@router.get("")
def list_alerts(
    status: str | None = Query(None, pattern="^(open|acknowledged|resolved|active)$"),
    kind: str | None = None, severity: str | None = None, building_id: int | None = None,
    meter_kind: str | None = None, limit: int = Query(200, le=1000),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user, limited to what they may see. Returns alerts, newest first,
    filtered by status ("active" means not resolved), kind, severity, building and meter kind.
    """
    # joinedload fetches the meter, unit, floor and building in the same query,
    # so building the reply does not run one extra query per alert
    q = _scoped(select(Alert), user).options(
        joinedload(Alert.meter).joinedload(Meter.unit).joinedload(Unit.floor).joinedload(Floor.building))
    if status == "active":
        q = q.where(Alert.status != "resolved")
    elif status:
        q = q.where(Alert.status == status)
    if kind:
        q = q.where(Alert.kind == kind)
    if severity:
        q = q.where(Alert.severity == severity)
    if building_id:
        q = q.where(Building.id == building_id)
    if meter_kind:
        q = q.where(Meter.kind == meter_kind)
    # unique() removes repeated rows of the same alert that joinedload can produce
    alerts = list(db.scalars(q.order_by(Alert.ts.desc(), Alert.id.desc()).limit(limit)).unique())
    return [alert_dict(a) for a in alerts]


@router.get("/stats")
def alert_stats(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user, limited to what they may see. Returns alert counts by status,
    and counts by kind for the alerts that are not resolved.
    """
    # one row per (status, kind) pair with its count, like SQL GROUP BY status, kind
    q = _scoped(select(Alert.status, Alert.kind, func.count()), user).group_by(Alert.status, Alert.kind)
    by_status: dict[str, int] = {}
    by_kind: dict[str, int] = {}
    for status, kind, n in db.execute(q).all():
        by_status[status] = by_status.get(status, 0) + n
        if status != "resolved":
            by_kind[kind] = by_kind.get(kind, 0) + n
    return {"by_status": by_status, "active_by_kind": by_kind}


@router.patch("/{alert_id}")
def update_alert(alert_id: int, body: AlertUpdate, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Wardens are limited to their own building. Sets an alert's status and note,
    records who changed it and pushes the change to live dashboards. Returns the alert.
    """
    alert = db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    if user.role == "manager" and alert.meter.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "This alert is not in your building")
    alert.status = body.status
    if body.note is not None:
        alert.note = body.note
    alert.updated_by = user.id
    db.commit()
    data = alert_dict(alert)
    hub.publish({"type": "alert", "alert": data, "update": True})  # update open dashboards straight away
    return data


@router.get("/{alert_id}/evidence")
def alert_evidence(alert_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The readings around an alert next to what is usual for each hour, to show why it fired."""
    alert = db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    unit = alert.meter.unit
    # a warden may only see their own building, a resident only their own unit
    wrong_building = user.role == "manager" and unit.floor.building_id != user.building_id
    wrong_unit = user.role == "resident" and unit.id != user.unit_id
    if wrong_building or wrong_unit:
        raise HTTPException(403, "Not allowed")
    start, end = alert.ts - timedelta(hours=24), alert.ts + timedelta(hours=12)  # chart window around the alert
    # also fetch the 7 days before that, to learn the usual level for each hour of the day
    rows = db.execute(select(Reading.ts, Reading.value).where(
        Reading.meter_id == alert.meter_id, Reading.ts >= start - timedelta(days=7), Reading.ts < end)).all()
    by_hour: dict[int, list[float]] = {}
    for ts, v in rows:
        if ts < start:  # only older readings count towards the usual level
            by_hour.setdefault(ts.hour, []).append(v)
    points = [{"t": ts.isoformat(), "value": round(v, 3),
               "usual": round(median(by_hour[ts.hour]), 3) if by_hour.get(ts.hour) else None,
               "flagged": ts == alert.ts}  # the reading that raised the alert
              for ts, v in sorted(rows) if ts >= start]  # only the chart window, oldest first
    return {"alert": alert_dict(alert), "unit": "kWh" if alert.meter.kind == "electricity" else "L",
            "points": points}
