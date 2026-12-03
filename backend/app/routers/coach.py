"""Energy Coach tips, campus status map and meter health."""
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import check_scope, current_user, default_scope, meters_in_scope, staff_only
from ..models import Alert, Building, Floor, Meter, Reading, Unit, User
from ..services import usage as U
from ..services.coach import tips

router = APIRouter(prefix="/api", tags=["coach"])

SEV_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}  # bigger number = more serious


@router.get("/coach/tips")
def coach_tips(
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit)$"), id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user, for a scope they may see (default: their own unit, building or campus).
    Returns the Energy Coach tips for the last 7 days.
    """
    if scope is None:
        scope, id = default_scope(user)  # no scope given: use the user's own
    check_scope(db, user, scope, id)  # 403 if the user may not see this scope
    return tips(db, scope, id, meters_in_scope)


@router.get("/status/map")
def status_map(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Every unit with a traffic-light status: alerts first, then usage per person vs its hostel."""
    now = U.data_now(db)
    end = now + timedelta(hours=1)
    start = end - timedelta(hours=24)  # the last 24 hours of data
    q = select(Building).options(selectinload(Building.floors).selectinload(Floor.units).selectinload(Unit.meters)) \
        .order_by(Building.name)
    if user.role != "admin":
        q = q.where(Building.id == user.building_id)  # non-admins only see their own building
    buildings = list(db.scalars(q))
    meter_ids = [m.id for b in buildings for f in b.floors for u in f.units for m in u.meters]
    used = U.totals_by_meter(db, meter_ids, start, end)
    alerts: dict[int, list[Alert]] = {}
    if meter_ids:
        for a in db.scalars(select(Alert).where(Alert.meter_id.in_(meter_ids), Alert.status != "resolved")):
            alerts.setdefault(a.meter_id, []).append(a)

    out = []
    for b in buildings:
        units = [u for f in b.floors for u in f.units]
        def per_person(u, kind):
            """A unit's usage per person in the last 24 hours. max(..., 1) avoids dividing by zero."""
            return sum(used.get(m.id, 0) for m in u.meters if m.kind == kind) / max(u.occupants, 1)
        # the hostel's average electricity per person, the yardstick for each unit
        avg_e = sum(per_person(u, "electricity") for u in units) / max(len(units), 1)
        floors = []
        for f in b.floors:
            cells = []
            for u in f.units:
                if user.role == "resident" and u.id != user.unit_id:  # residents only see their own unit
                    continue
                unit_alerts = [a for m in u.meters for a in alerts.get(m.id, [])]
                worst = max((SEV_RANK[a.severity] for a in unit_alerts), default=0)  # worst open alert, 0 = none
                e = per_person(u, "electricity")
                ratio = e / avg_e if avg_e else 1.0  # 1.0 means exactly the hostel average
                if worst >= 3:  # a high or critical alert
                    status = "red"
                elif worst or ratio >= 1.25:  # any alert, or 25% or more above the hostel average
                    status = "amber"
                else:
                    status = "green"
                cells.append({
                    "unit_id": u.id, "name": u.name, "occupants": u.occupants, "status": status,
                    "kwh_24h": round(sum(used.get(m.id, 0) for m in u.meters if m.kind == "electricity"), 1),
                    "water_24h": round(sum(used.get(m.id, 0) for m in u.meters if m.kind == "water"), 0),
                    "vs_hostel_pct": round((ratio - 1) * 100, 0),  # percent above (+) or below (-) the hostel
                    "alerts": [{"id": a.id, "kind": a.kind, "severity": a.severity, "message": a.message}
                               for a in sorted(unit_alerts, key=lambda a: -SEV_RANK[a.severity])],
                })
            if cells:
                floors.append({"floor_id": f.id, "name": f.name, "number": f.number, "units": cells})
        out.append({"building_id": b.id, "name": b.name, "code": b.code, "floors": floors})
    return {"as_of": now.isoformat(), "buildings": out}


@router.get("/status/health")
def meter_health(db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Meters that stopped reporting: no reading for 3+ hours before the latest data."""
    now = U.data_now(db)
    # for each meter: the time and number of its readings in the last 24 hours.
    # outerjoin keeps meters with no readings at all (they get None and 0).
    q = select(Meter, func.max(Reading.ts), func.count(Reading.id)).outerjoin(
        Reading, (Reading.meter_id == Meter.id) & (Reading.ts >= now - timedelta(hours=24))
    ).group_by(Meter.id)
    rows = db.execute(q).all()
    meters = []
    for m, last, count in rows:
        b_id = m.unit.floor.building_id
        if user.role == "manager" and b_id != user.building_id:  # wardens only see their own building
            continue
        if not m.active:
            state = "disabled"
        elif last is None:
            state = "offline"
        elif now - last >= timedelta(hours=3):  # silent for 3 hours or more
            state = "offline"
        elif count < 20:  # fewer than 20 of the 24 hourly readings arrived
            state = "gaps"
        else:
            state = "ok"
        meters.append({"meter_id": m.id, "serial": m.serial, "kind": m.kind, "state": state,
                       "last_reading": last.isoformat() if last else None, "readings_24h": count,
                       "location": f"{m.unit.floor.building.name} · {m.unit.floor.name} · {m.unit.name}"})
    counts = {s: sum(1 for x in meters if x["state"] == s) for s in ("ok", "gaps", "offline", "disabled")}
    # worst first: offline, gaps, disabled, then ok
    meters.sort(key=lambda x: ({"offline": 0, "gaps": 1, "disabled": 2, "ok": 3}[x["state"]], x["serial"]))
    return {"as_of": now.isoformat(), "counts": counts, "meters": meters}
