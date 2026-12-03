"""Saving targets and monthly reports."""
import csv
import io
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import admin_only, current_user, meters_in_scope, staff_only
from ..models import Building, Floor, Meter, Target, Unit, User
from ..schemas import TargetIn
from ..services import usage as U

router = APIRouter(prefix="/api", tags=["targets"])


def _day(d: date) -> datetime:
    """Turn a date into a datetime at midnight, to compare with reading timestamps."""
    return datetime(d.year, d.month, d.day)


def _target_meter_ids(db: Session, t_kind: str, building_id: int | None) -> list[int]:
    """Ids of the meters a target covers: one building's, or the whole campus if no building."""
    scope = ("building", building_id) if building_id else ("campus", None)
    return [m.id for m in meters_in_scope(db, *scope, kind=t_kind)]


def compute_baseline(db: Session, kind: str, building_id: int | None, start: date, end: date) -> float:
    """Average daily usage over the 28 days before the target starts (or before the latest data),
    multiplied by the number of days in the target period."""
    ids = _target_meter_ids(db, kind, building_id)
    now = U.data_now(db)
    ref_end = min(_day(start), datetime(now.year, now.month, now.day))  # never use data from the target period
    ref_start = ref_end - timedelta(days=28)
    used = U.total(db, ids, ref_start, ref_end)
    days = (end - start).days + 1  # +1 because both the start and end days count
    return round(used / 28 * days, 1)  # average per day x days in the target


def progress(db: Session, t: Target) -> dict:
    """Work out how a target is doing: usage so far, the full-period projection and a status.
    on_track: projection meets the goal; at_risk: between goal and baseline; off_track: above
    the baseline; upcoming: not started yet.
    """
    now = U.data_now(db)
    total_days = (t.end - t.start).days + 1
    elapsed = max(0, min(total_days, (now.date() - t.start).days + 1))  # days passed, 0 to total_days
    ids = _target_meter_ids(db, t.kind, t.building_id)
    # usage from the start date up to the end date or the latest data, whichever comes first
    actual = U.total(db, ids, _day(t.start), min(_day(t.end) + timedelta(days=1), now + timedelta(hours=1)))
    goal = t.baseline * (1 - t.reduction_pct / 100)  # baseline minus the promised percentage
    projected = actual / elapsed * total_days if elapsed else 0.0  # if the same daily rate continues
    if elapsed == 0:
        status = "upcoming"
    elif projected <= goal:
        status = "on_track"
    elif projected <= t.baseline:
        status = "at_risk"
    else:
        status = "off_track"
    building = db.get(Building, t.building_id) if t.building_id else None
    return {
        "id": t.id, "name": t.name, "kind": t.kind, "unit": "kWh" if t.kind == "electricity" else "L",
        "building_id": t.building_id, "building_name": building.name if building else "Whole campus",
        "start": t.start.isoformat(), "end": t.end.isoformat(),
        "baseline": round(t.baseline, 1), "reduction_pct": t.reduction_pct, "goal": round(goal, 1),
        "actual": round(actual, 1), "projected": round(projected, 1),
        "expected_so_far": round(goal * elapsed / total_days, 1),  # where usage should be by now
        "days_elapsed": elapsed, "days_total": total_days, "status": status,
        "projected_saving_pct": round((t.baseline - projected) / t.baseline * 100, 1) if elapsed and t.baseline else None,
    }


@router.get("/targets")
def list_targets(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user. Returns targets with their progress, newest first.
    Non-admins see their own building's targets and the campus-wide ones.
    """
    q = select(Target).order_by(Target.start.desc())
    if user.role != "admin":
        q = q.where((Target.building_id == user.building_id) | (Target.building_id.is_(None)))
    return [progress(db, t) for t in db.scalars(q)]


@router.post("/targets", status_code=201)
def create_target(body: TargetIn, db: Session = Depends(get_db), user: User = Depends(admin_only)):
    """Admin only. Creates a saving target and returns it with its progress.
    If no baseline is given it is worked out from the 28 days of data before the start.
    """
    if body.end < body.start:
        raise HTTPException(400, "End date must be after start date")
    if body.building_id and not db.get(Building, body.building_id):
        raise HTTPException(404, "Building not found")
    baseline = body.baseline or compute_baseline(db, body.kind, body.building_id, body.start, body.end)
    if baseline <= 0:
        raise HTTPException(400, "Not enough past data to compute a baseline; enter one manually")
    t = Target(name=body.name, kind=body.kind, building_id=body.building_id, baseline=baseline,
               reduction_pct=body.reduction_pct, start=body.start, end=body.end, created_by=user.id)
    db.add(t)
    db.commit()
    return progress(db, t)


@router.delete("/targets/{target_id}", status_code=204)
def delete_target(target_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Deletes a target."""
    t = db.get(Target, target_id)
    if not t:
        raise HTTPException(404, "Target not found")
    db.delete(t)
    db.commit()


# ---- reports --------------------------------------------------------------
def _month_bounds(month: str | None, db: Session) -> tuple[datetime, datetime, str]:
    """Turn "YYYY-MM" (default: month of the latest data) into
    (first day, first day of the next month, label).
    """
    if month:
        try:
            first = datetime.strptime(month, "%Y-%m")
        except ValueError as e:
            raise HTTPException(400, "month must look like 2026-11") from e
    else:
        now = U.data_now(db)
        first = datetime(now.year, now.month, 1)
    # next month; December rolls over to January of the next year
    nxt = datetime(first.year + (first.month == 12), first.month % 12 + 1, 1)
    return first, nxt, first.strftime("%Y-%m")


def _report_rows(db: Session, user: User, first: datetime, nxt: datetime, building_id: int | None):
    """One row per meter: usage this month and the period before, change, use per person, alerts.
    A manager (warden) always gets their own building, whatever building_id was asked for.
    """
    if user.role == "manager":
        building_id = user.building_id
    q = select(Meter, Unit, Floor, Building).join(Unit, Meter.unit_id == Unit.id) \
        .join(Floor, Unit.floor_id == Floor.id).join(Building, Floor.building_id == Building.id) \
        .order_by(Building.name, Floor.number, Unit.name, Meter.kind)
    if building_id:
        q = q.where(Building.id == building_id)
    rows = db.execute(q).all()
    span = (first - timedelta(days=(nxt - first).days), first)  # same number of days just before
    cur = U.totals_by_meter(db, [m.id for m, *_ in rows], first, nxt)
    prev = U.totals_by_meter(db, [m.id for m, *_ in rows], *span)
    alerts = U.alert_counts(db, [m.id for m, *_ in rows], first, nxt)
    out = []
    for m, u, f, b in rows:
        v = round(cur.get(m.id, 0.0), 2)
        p = round(prev.get(m.id, 0.0), 2)
        out.append({
            "building": b.name, "floor": f.name, "unit": u.name, "occupants": u.occupants,
            "meter": m.serial, "kind": m.kind, "unit_of_measure": "kWh" if m.kind == "electricity" else "L",
            "usage": v, "previous_period": p, "change_pct": U.pct_change(v, p),
            "per_occupant": round(v / u.occupants, 2) if u.occupants else None,
            "alerts": alerts.get(m.id, 0),
        })
    return out


@router.get("/reports/monthly")
def monthly_report(
    month: str | None = Query(None), building_id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(staff_only),
):
    """Staff only. Wardens see their own building. Returns the monthly report rows
    plus totals for electricity and water.
    """
    first, nxt, label = _month_bounds(month, db)
    rows = _report_rows(db, user, first, nxt, building_id)
    totals = {}
    for kind in ("electricity", "water"):
        ks = [r for r in rows if r["kind"] == kind]
        totals[kind] = {"usage": round(sum(r["usage"] for r in ks), 1),
                        "previous_period": round(sum(r["previous_period"] for r in ks), 1),
                        "alerts": sum(r["alerts"] for r in ks)}
        totals[kind]["change_pct"] = U.pct_change(totals[kind]["usage"], totals[kind]["previous_period"])
    return {"month": label, "rows": rows, "totals": totals}


@router.get("/reports/monthly.csv")
def monthly_report_csv(
    month: str | None = Query(None), building_id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(staff_only),
):
    """Staff only. Wardens see their own building. The same monthly report as a CSV download."""
    first, nxt, label = _month_bounds(month, db)
    rows = _report_rows(db, user, first, nxt, building_id)
    buf = io.StringIO()
    fields = ["building", "floor", "unit", "occupants", "meter", "kind", "unit_of_measure", "usage",
              "previous_period", "change_pct", "per_occupant", "alerts"]
    writer = csv.DictWriter(buf, fieldnames=fields)
    writer.writeheader()
    writer.writerows(rows)
    buf.seek(0)
    # Content-Disposition: attachment makes the browser download the file instead of showing it
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="sparkwatch-report-{label}.csv"'},
    )
