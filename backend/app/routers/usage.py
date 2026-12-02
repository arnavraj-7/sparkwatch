"""Usage charts, dashboard summary, breakdowns and forecast."""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import check_scope, current_user, default_scope, meters_in_scope
from ..models import Alert, Building, Floor, Meter, Unit, User
from ..services import usage as U
from ..services.forecast import forecast_daily

router = APIRouter(prefix="/api/usage", tags=["usage"])

# how far back a chart goes by default for each granularity
SPAN = {"hour": timedelta(hours=48), "day": timedelta(days=30), "week": timedelta(weeks=12),
        "month": timedelta(days=365)}


def _resolve_scope(db, user, scope, scope_id):
    """Use the user's default scope if none was given, then check they may see it.
    Returns (scope, id); 400 if a scope other than campus has no id.
    """
    if scope is None:
        scope, scope_id = default_scope(user)
    if scope != "campus" and scope_id is None:
        raise HTTPException(400, "id is required for this scope")
    check_scope(db, user, scope, scope_id)
    return scope, scope_id


@router.get("/series")
def usage_series(
    kind: str = Query("electricity", pattern="^(electricity|water)$"),
    granularity: str = Query("day", pattern="^(hour|day|week|month)$"),
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit|meter)$"),
    id: int | None = None,
    start: datetime | None = None, end: datetime | None = None,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user, for a scope they may see. Returns usage points for a chart,
    one per hour, day, week or month.
    """
    scope, scope_id = _resolve_scope(db, user, scope, id)
    now = U.data_now(db)
    end = end or U._next(U.bucket(now, granularity), granularity)  # include the latest bucket
    start = start or (end - SPAN[granularity])
    if end <= start:
        raise HTTPException(400, "end must be after start")
    if (end - start) > timedelta(days=800):  # limit how much one request can ask for
        raise HTTPException(400, "Range too long")
    meters = meters_in_scope(db, scope, scope_id, kind)
    return {"scope": scope, "id": scope_id, "kind": kind, "granularity": granularity,
            "unit": "kWh" if kind == "electricity" else "L",
            "points": U.series(db, meters, start, end, granularity)}


@router.get("/summary")
def summary(
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit)$"), id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """KPI tiles for the dashboard: today vs yesterday, last 7 days, month to date, open alerts."""
    scope, scope_id = _resolve_scope(db, user, scope, id)
    now = U.data_now(db)
    today = datetime(now.year, now.month, now.day)
    month_start = datetime(now.year, now.month, 1)
    hours_today = now.hour + 1  # hours of today so far, counting this one
    out = {"as_of": now.isoformat(), "scope": scope, "id": scope_id, "kinds": {}}
    for kind in ("electricity", "water"):
        ids = [m.id for m in meters_in_scope(db, scope, scope_id, kind)]
        today_v = U.total(db, ids, today, now + timedelta(hours=1))
        # Same hours yesterday, so a half-finished day is compared fairly.
        yday_v = U.total(db, ids, today - timedelta(days=1), today - timedelta(days=1) + timedelta(hours=hours_today))
        # Rolling 7 x 24 hours, so a half-finished day doesn't skew the comparison.
        end = now + timedelta(hours=1)
        week_v = U.total(db, ids, end - timedelta(days=7), end)
        prev_week_v = U.total(db, ids, end - timedelta(days=14), end - timedelta(days=7))
        out["kinds"][kind] = {
            "unit": "kWh" if kind == "electricity" else "L",
            "today": today_v, "same_time_yesterday": yday_v, "today_change_pct": U.pct_change(today_v, yday_v),
            "last_7_days": week_v, "prev_7_days": prev_week_v, "week_change_pct": U.pct_change(week_v, prev_week_v),
            "month_to_date": U.total(db, ids, month_start, now + timedelta(hours=1)),
            "meters": len(ids),
        }
    meter_ids = [m.id for m in meters_in_scope(db, scope, scope_id)]
    rows = db.execute(
        # number of unresolved alerts for each severity
        select(Alert.severity, func.count()).where(Alert.meter_id.in_(meter_ids), Alert.status != "resolved")
        .group_by(Alert.severity)
    ).all() if meter_ids else []  # no meters: skip the query
    # start every severity at 0, then fill in the real counts
    out["open_alerts"] = {s: 0 for s in ("critical", "high", "medium", "low")} | dict(rows)
    return out


@router.get("/breakdown")
def breakdown(
    kind: str = Query("electricity", pattern="^(electricity|water)$"),
    scope: str | None = Query(None, pattern="^(campus|building|floor)$"), id: int | None = None,
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Usage of each child: buildings of the campus, floors of a building, units of a floor."""
    scope, scope_id = _resolve_scope(db, user, scope, id)
    now = U.data_now(db)
    end = now + timedelta(hours=1)
    start = end - timedelta(days=days)
    prev_start = start - timedelta(days=days)  # same length just before, for the change %
    q = select(Meter, Unit, Floor, Building).join(Unit, Meter.unit_id == Unit.id) \
        .join(Floor, Unit.floor_id == Floor.id).join(Building, Floor.building_id == Building.id) \
        .where(Meter.kind == kind)
    if scope == "building":
        q = q.where(Building.id == scope_id)
    elif scope == "floor":
        q = q.where(Floor.id == scope_id)
    rows = db.execute(q).all()
    cur = U.totals_by_meter(db, [m.id for m, *_ in rows], start, end)
    prev = U.totals_by_meter(db, [m.id for m, *_ in rows], prev_start, start)

    groups: dict[int, dict] = {}
    for m, u, f, b in rows:
        # group by the level below the scope: campus -> buildings, building -> floors, floor -> units
        if scope == "campus":
            key, name, child = b.id, b.name, "building"
        elif scope == "building":
            key, name, child = f.id, f"{f.name}", "floor"
        else:
            key, name, child = u.id, u.name, "unit"
        g = groups.setdefault(key, {"id": key, "name": name, "level": child, "value": 0.0, "previous": 0.0,
                                    "occupants": 0, "_units": set()})
        g["value"] += cur.get(m.id, 0.0)
        g["previous"] += prev.get(m.id, 0.0)
        if u.id not in g["_units"]:  # count each unit's people only once
            g["_units"].add(u.id)
            g["occupants"] += u.occupants
    out = []
    for g in groups.values():
        g.pop("_units")  # remove the helper set; a set cannot be sent as JSON
        g["value"], g["previous"] = round(g["value"], 2), round(g["previous"], 2)
        g["change_pct"] = U.pct_change(g["value"], g["previous"])
        g["per_occupant"] = round(g["value"] / g["occupants"], 2) if g["occupants"] else None
        out.append(g)
    return {"kind": kind, "days": days, "items": sorted(out, key=lambda x: -x["value"])}


@router.get("/forecast")
def forecast(
    kind: str = Query("electricity", pattern="^(electricity|water)$"),
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit)$"), id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user, for a scope they may see. Predicts daily usage for the next 30 days
    from about 8 weeks of history and compares it with the last 30 days.
    """
    scope, scope_id = _resolve_scope(db, user, scope, id)
    now = U.data_now(db)
    # only use complete days: today counts once its last hour (11 PM) has data
    last_full_day = (now - timedelta(days=1)).date() if now.hour < 23 else now.date()
    ids = [m.id for m in meters_in_scope(db, scope, scope_id, kind)]
    history = U.daily_totals(db, ids, last_full_day - timedelta(days=55), last_full_day)
    predicted = forecast_daily(history, 30)
    last_30 = sum(v for _, v in history[-30:])
    next_30 = sum(v for _, v in predicted)
    return {
        "kind": kind, "unit": "kWh" if kind == "electricity" else "L",
        "history": [{"date": d.isoformat(), "value": v} for d, v in history],
        "forecast": [{"date": d.isoformat(), "value": v} for d, v in predicted],
        "last_30_days": round(last_30, 1), "next_30_days": round(next_30, 1),
        "change_pct": U.pct_change(next_30, last_30),
        "method": "Linear trend over the last 8 weeks plus the average day-of-week pattern",
    }
