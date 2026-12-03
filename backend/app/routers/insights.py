"""Bill estimator, carbon footprint and eco-challenge leaderboard."""
from calendar import monthrange
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import check_scope, current_user, default_scope
from ..models import Building, Floor, Meter, Unit, User
from ..services import billing, carbon
from ..services import usage as U

router = APIRouter(prefix="/api/insights", tags=["insights"])


def _meter_rows(db: Session, scope: str, scope_id: int | None, kind: str):
    """Every meter of one kind inside a scope, with its unit, floor and building.
    Returns rows of (meter, unit, floor, building).
    """
    q = select(Meter, Unit, Floor, Building).join(Unit, Meter.unit_id == Unit.id) \
        .join(Floor, Unit.floor_id == Floor.id).join(Building, Floor.building_id == Building.id) \
        .where(Meter.kind == kind)
    if scope == "building":
        q = q.where(Building.id == scope_id)
    elif scope == "floor":
        q = q.where(Floor.id == scope_id)
    elif scope == "unit":
        q = q.where(Unit.id == scope_id)
    return db.execute(q).all()


def _scope(db, user, scope, scope_id):
    """Use the user's default scope if none was given, then check they may see it.
    Returns (scope, id).
    """
    if scope is None:
        scope, scope_id = default_scope(user)
    check_scope(db, user, scope, scope_id)
    return scope, scope_id


# ---- bill estimator -------------------------------------------------------
class Slab(BaseModel):
    """One step of a tariff: `rate` rupees per unit for usage up to `upto` (None = no upper limit)."""
    upto: float | None = Field(default=None, gt=0)
    rate: float = Field(ge=0)


class BillIn(BaseModel):
    """Request body for the bill estimator. Tariff fields left empty use the default tariff."""
    kind: str = Field("electricity", pattern="^(electricity|water)$")
    scope: str | None = Field(None, pattern="^(campus|building|floor|unit)$")
    id: int | None = None
    month: str | None = None                      # YYYY-MM, default = month of the latest data
    reduction_pct: float = Field(10, ge=0, le=90)  # what-if saving
    slabs: list[Slab] | None = None
    fixed_charge: float | None = Field(None, ge=0)
    water_rate_per_kl: float | None = Field(None, ge=0)


@router.get("/tariff")
def tariff(_=Depends(current_user)):
    """Any signed-in user. The official electricity tariff the bill uses (shown locked on the Bill page)."""
    return {
        "slabs": [{"upto": u, "rate": r} for u, r in billing.DEFAULT_ELECTRICITY_SLABS],
        "fixed_charge": billing.DEFAULT_FIXED_CHARGE,
        "fixed_per_kw": billing.FIXED_CHARGE_PER_KW,
        "assumed_load_kw": billing.ASSUMED_LOAD_KW,
        "water_rate_per_kl": billing.DEFAULT_WATER_RATE_PER_KL,
        "locked": True,
        "note": billing.TARIFF_SOURCE,
    }


@router.post("/bill")
def estimate_bill(body: BillIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user, for a scope they may see. Works out the bill so far this month,
    projects it to the whole month and shows the saving if usage fell by `reduction_pct`.
    """
    scope, scope_id = _scope(db, user, body.scope, body.id)
    now = U.data_now(db)
    if body.month:
        try:
            first = datetime.strptime(body.month, "%Y-%m")
        except ValueError as e:
            raise HTTPException(400, "month must look like 2026-11") from e
    else:
        first = datetime(now.year, now.month, 1)
    days_in_month = monthrange(first.year, first.month)[1]  # 28 to 31
    nxt = first + timedelta(days=days_in_month)  # first day of the next month
    data_end = min(nxt, now + timedelta(hours=1))  # stop at the latest data if the month is not over
    elapsed_days = max((data_end - first).total_seconds() / 86400, 0)  # days covered so far, can be a fraction
    if elapsed_days <= 0:
        raise HTTPException(400, "No data for that month yet")

    slabs = None
    if body.slabs:
        # every slab except the last needs an upper limit; the last covers everything above
        if any(s.upto is None for s in body.slabs[:-1]) or body.slabs[-1].upto is not None:
            raise HTTPException(400, "Only the last slab can be open-ended")
        slabs = [(s.upto, s.rate) for s in body.slabs]

    rows = _meter_rows(db, scope, scope_id, body.kind)
    used = U.totals_by_meter(db, [m.id for m, *_ in rows], first, data_end)
    scale = days_in_month / elapsed_days  # e.g. 10 days of data in a 30-day month gives x3
    actual_by_unit, projected_by_unit = {}, {}
    # add up the meters of each unit: the bill is worked out per unit (one connection each)
    for m, u, *_ in rows:
        actual_by_unit[u.id] = actual_by_unit.get(u.id, 0.0) + used.get(m.id, 0.0)
    for uid, v in actual_by_unit.items():
        projected_by_unit[uid] = v * scale
    # the same projection with the what-if saving applied
    whatif_by_unit = {uid: v * (1 - body.reduction_pct / 100) for uid, v in projected_by_unit.items()}

    kw = {"slabs": slabs, "fixed": body.fixed_charge, "water_rate": body.water_rate_per_kl}
    projected = billing.estimate(projected_by_unit, body.kind, **kw)
    whatif = billing.estimate(whatif_by_unit, body.kind, **kw)
    return {
        "kind": body.kind, "unit": "kWh" if body.kind == "electricity" else "L",
        "month": first.strftime("%Y-%m"), "days_with_data": round(elapsed_days, 1), "days_in_month": days_in_month,
        "connections": len(actual_by_unit),
        "actual_so_far": billing.estimate(actual_by_unit, body.kind, **kw),
        "projected": projected,
        "what_if": {**whatif, "reduction_pct": body.reduction_pct,
                    "saving": round(projected["total"] - whatif["total"], 2)},
    }


# ---- carbon ---------------------------------------------------------------
@router.get("/carbon")
def carbon_footprint(
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit)$"), id: int | None = None,
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user, for a scope they may see. Returns the CO2 from electricity
    over the last `days` days, compared with the period before.
    """
    scope, scope_id = _scope(db, user, scope, id)
    now = U.data_now(db)
    end = now + timedelta(hours=1)
    start = end - timedelta(days=days)
    rows = _meter_rows(db, scope, scope_id, "electricity")
    ids = [m.id for m, *_ in rows]
    # a unit can have several meters, so the dict counts each unit's people only once
    occupants = sum({u.id: u.occupants for _, u, *_ in rows}.values())
    kwh = U.total(db, ids, start, end)
    prev = U.total(db, ids, start - timedelta(days=days), start)
    return {"scope": scope, "id": scope_id, "days": days, "occupants": occupants,
            **carbon.footprint(kwh, prev, occupants, days)}


# ---- leaderboard ----------------------------------------------------------
@router.get("/leaderboard")
def leaderboard(
    group: str = Query("wing", pattern="^(wing|floor|building)$"),
    kind: str = Query("electricity", pattern="^(electricity|water)$"),
    days: int = Query(7, ge=1, le=60),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Rank groups by how much they cut usage per person versus the previous period."""
    now = U.data_now(db)
    end = now + timedelta(hours=1)
    start = end - timedelta(days=days)
    rows = _meter_rows(db, "campus", None, kind)  # the whole campus, for every user
    ids = [m.id for m, *_ in rows]
    cur = U.totals_by_meter(db, ids, start, end)
    prev = U.totals_by_meter(db, ids, start - timedelta(days=days), start)

    groups: dict[str, dict] = {}
    for m, u, f, b in rows:
        if group == "building":
            key, name = f"b{b.id}", b.name
        elif group == "floor":
            key, name = f"f{f.id}", f"{b.name} · {f.name}"
        else:
            # default: group by wing ('Main' if the unit has no wing name)
            key, name = f"w{b.id}-{u.wing}", f"{b.name} · {u.wing or 'Main'} wing"
        g = groups.setdefault(key, {"key": key, "name": name, "building": b.name, "usage": 0.0,
                                    "previous": 0.0, "occupants": 0, "_units": set()})
        g["usage"] += cur.get(m.id, 0.0)
        g["previous"] += prev.get(m.id, 0.0)
        if u.id not in g["_units"]:  # count each unit's people only once
            g["_units"].add(u.id)
            g["occupants"] += u.occupants

    items = []
    for g in groups.values():
        g.pop("_units")  # remove the helper set; a set cannot be sent as JSON
        occ = max(g["occupants"], 1)  # avoid dividing by zero
        per_now, per_prev = g["usage"] / occ / days, g["previous"] / occ / days
        # percent drop in usage per person per day compared with the previous period
        saving = round((per_prev - per_now) / per_prev * 100, 1) if per_prev > 0 else 0.0
        items.append({**g, "usage": round(g["usage"], 1), "previous": round(g["previous"], 1),
                      "per_occupant_day": round(per_now, 2), "saving_pct": saving,
                      "points": max(0, round(saving * 10))})  # 10 points per percent saved, never negative
    items.sort(key=lambda x: (-x["saving_pct"], x["per_occupant_day"]))  # biggest saving first, ties by lower use
    for i, it in enumerate(items, start=1):
        it["rank"] = i
    return {"group": group, "kind": kind, "days": days, "unit": "kWh" if kind == "electricity" else "L",
            "items": items}
