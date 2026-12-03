"""Energy Coach: plain-language tips generated from the meter data.

No AI service needed: each rule looks at one pattern (standby load, night share,
comparison with similar units, weekly trend, weekend use, open problems) and
says what it means and roughly what fixing it would save.
"""
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Alert, Building, Floor, Meter, Reading, Unit
from . import usage as U
from ..config import LEAK_MIN_FLOW
from .impact import alert_impact, marginal_rate

DAYS = 7  # the tips look at the last 7 days of data


def _hourly(db: Session, meter_ids: list[int], start: datetime, end: datetime) -> dict[datetime, float]:
    """Add up the readings of several meters for each hour between `start` and `end`.
    Returns {hour timestamp: total value}, empty if there are no meters.
    """
    sums: dict[datetime, float] = {}
    if not meter_ids:
        return sums
    for ts, v in db.execute(select(Reading.ts, Reading.value).where(
            Reading.meter_id.in_(meter_ids), Reading.ts >= start, Reading.ts < end)).all():
        sums[ts] = sums.get(ts, 0.0) + v
    return sums


def always_on(hourly: dict[datetime, float]) -> dict | None:
    """Standby ('vampire') load: the level usage never drops below, hour after hour.

    Uses the 5th percentile of hourly usage so a single odd reading doesn't count.
    """
    values = sorted(hourly.values())
    if len(values) < 48:  # need at least two days of hourly data to judge
        return None
    floor = values[max(0, int(len(values) * 0.05) - 1)]  # the value 5% of the way up the sorted list
    total = sum(values)
    share = floor * len(values) / total if total else 0.0  # standby level over every hour, as a share of all usage
    return {"kwh_per_hour": round(floor, 2), "kwh_per_day": round(floor * 24, 1), "share_pct": round(share * 100, 1)}


def _peer_scope(db: Session, scope: str, scope_id: int | None):
    """The group a scope is compared with: units of the same building, or other buildings."""
    if scope == "unit":
        unit = db.get(Unit, scope_id)
        # returns (peer scope, peer id, number of people in the scope being checked)
        return "building", unit.floor.building_id, unit.occupants
    if scope == "floor":
        floor = db.get(Floor, scope_id)
        occ = sum(u.occupants for u in floor.units)
        return "building", floor.building_id, occ
    if scope == "building":
        b = db.get(Building, scope_id)
        occ = sum(u.occupants for f in b.floors for u in f.units)
        return "campus", None, occ
    return None, None, None


def _occupants(db: Session, scope: str, scope_id: int | None) -> int:
    """Total number of people living in a scope.
    Returns at least 1, so it is always safe to divide by it.
    """
    q = select(Unit.occupants).join(Floor)
    if scope == "building":
        q = q.where(Floor.building_id == scope_id)
    elif scope == "floor":
        q = q.where(Floor.id == scope_id)
    elif scope == "unit":
        q = q.where(Unit.id == scope_id)
    return sum(db.scalars(q)) or 1


def tips(db: Session, scope: str, scope_id: int | None, meters_fn) -> dict:
    """Run every coach rule for one scope and return the tips, problems and biggest savings first.
    `meters_fn(db, scope, id, kind)` lists the meters of a scope; the router passes it in.
    """
    now = U.data_now(db)
    end = now + timedelta(hours=1)  # include the latest hour of data
    start = end - timedelta(days=DAYS)
    out: list[dict] = []
    e_ids = [m.id for m in meters_fn(db, scope, scope_id, "electricity")]
    w_ids = [m.id for m in meters_fn(db, scope, scope_id, "water")]
    rate_e = marginal_rate("electricity")  # rupees per extra kWh, turns kWh into money

    hourly = _hourly(db, e_ids, start, end)
    total_e = sum(hourly.values())

    # 1. Standby load
    standby = always_on(hourly)
    if standby and standby["share_pct"] >= 40:
        cut = standby["kwh_per_day"] * 0.1  # assume a tenth of the standby load can be switched off
        out.append({
            "id": "standby", "level": "warn", "category": "Standby load",
            "title": f"{standby['share_pct']:.0f}% of electricity is always-on load",
            "detail": f"Usage never drops below {standby['kwh_per_hour']} kWh an hour. Part of that is fans while "
                      f"people sleep, but idle chargers, water coolers and common-room equipment add up. "
                      f"Trimming a tenth of it saves about {cut:.0f} kWh a day.",
            "saving_inr_month": round(cut * rate_e * 30),  # kWh a day x rupees per kWh x 30 days
        })

    # 2. Night share
    if total_e:
        night = sum(v for ts, v in hourly.items() if ts.hour < 5)  # hours 0 to 4: midnight to 5 AM
        share = night / total_e * 100
        if share >= 20:
            out.append({
                "id": "night", "level": "warn", "category": "Night use",
                "title": f"{share:.0f}% of electricity is used between midnight and 5 AM",
                "detail": "Most rooms are asleep then. Check corridor lights, geysers and ACs on timers.",
                # assume a quarter of night use can be saved: per day, in rupees, for 30 days
                "saving_inr_month": round(night / DAYS * 0.25 * rate_e * 30),
            })

    # 3. Compared with peers, per person
    peer_scope, peer_id, occ = _peer_scope(db, scope, scope_id)
    if peer_scope and occ:
        peer_ids = [m.id for m in meters_fn(db, peer_scope, peer_id, "electricity")]
        peer_total = U.total(db, peer_ids, start, end)
        peer_occ = _occupants(db, peer_scope, peer_id)
        # kWh per person per day: this scope, and the average of its peer group
        mine, avg = total_e / occ / DAYS, peer_total / peer_occ / DAYS
        if avg:
            diff = (mine - avg) / avg * 100  # percent above (+) or below (-) the average
            label = "the hostel average" if peer_scope == "building" else "the campus average"
            if diff >= 10:  # only mention differences of 10% or more
                out.append({
                    "id": "peer", "level": "warn", "category": "Comparison",
                    "title": f"Uses {diff:.0f}% more electricity per person than {label}",
                    "detail": f"{mine:.2f} kWh per person per day against {avg:.2f}. "
                              f"Matching the average would save about {(mine - avg) * occ:.0f} kWh a day.",
                    # extra kWh per person per day x people x rupees per kWh x 30 days
                    "saving_inr_month": round((mine - avg) * occ * rate_e * 30),
                })
            elif diff <= -10:
                out.append({
                    "id": "peer", "level": "good", "category": "Comparison",
                    "title": f"Uses {-diff:.0f}% less electricity per person than {label}",
                    "detail": f"{mine:.2f} kWh per person per day against {avg:.2f}. Keep it up.",
                    "saving_inr_month": None,
                })

    # 4. Week-on-week trend
    prev_e = U.total(db, e_ids, start - timedelta(days=DAYS), start)
    change = U.pct_change(total_e, prev_e)  # percent change against the 7 days before
    if change is not None and abs(change) >= 5:  # ignore changes smaller than 5%
        out.append({
            "id": "trend", "level": "good" if change < 0 else "warn", "category": "Trend",
            "title": f"Electricity {'down' if change < 0 else 'up'} {abs(change):.0f}% on last week",
            "detail": "The saving effort is showing in the data." if change < 0
                      else "Look at the usage chart for the days that went up.",
            "saving_inr_month": None,
        })

    # 5. Weekend daytime
    # hourly use from 9 AM to 5 PM, on weekends (Saturday, Sunday) and on weekdays
    wk = [v for ts, v in hourly.items() if ts.weekday() >= 5 and 9 <= ts.hour <= 16]
    wd = [v for ts, v in hourly.items() if ts.weekday() < 5 and 9 <= ts.hour <= 16]
    if wk and wd:
        ratio = (sum(wk) / len(wk)) / (sum(wd) / len(wd))  # average weekend hour / average weekday hour
        if ratio >= 1.4:
            out.append({
                "id": "weekend", "level": "info", "category": "Weekend",
                "title": f"Weekend daytime use is {ratio:.1f}x weekdays",
                "detail": "Residents are in during the day at weekends. A weekend switch-off reminder "
                          "usually helps.",
                "saving_inr_month": None,
            })

    # 6. Water at night, meter by meter (slow leaks that may be below the alert threshold)
    running = []
    for mid in w_ids:
        # this meter's night readings, smallest first
        night_w = sorted(v for ts, v in _hourly(db, [mid], start, end).items() if ts.hour < 5)
        if len(night_w) >= 10:  # need enough night readings to judge
            floor = night_w[len(night_w) // 10]  # 10th percentile: the flow that is almost always there
            if floor >= LEAK_MIN_FLOW:  # a steady flow this high at night suggests a leak
                running.append((db.get(Meter, mid), floor))
    if running:
        lost = sum(f for _, f in running)  # litres an hour lost across those meters
        names = ", ".join(f"{m.serial} ({f:.0f} L/h)" for m, f in running[:4])  # name at most four meters
        out.append({
            "id": "water-night", "level": "warn", "category": "Water",
            "title": f"Water never stops at night on {len(running)} meter{'s' if len(running) > 1 else ''}",
            "detail": f"{names}. A constant flow at 3 AM usually means a running cistern or dripping tap.",
            # litres an hour x 24 hours x 30 days x rupees per litre
            "saving_inr_month": round(lost * 24 * 30 * marginal_rate("water")),
        })

    # 7. Unresolved problems
    meter_ids = e_ids + w_ids
    if meter_ids:
        # alerts on these meters that are not resolved yet
        active = list(db.scalars(select(Alert).where(Alert.meter_id.in_(meter_ids), Alert.status != "resolved")))
        monthly = 0.0
        for a in active:
            imp = alert_impact(a.kind, a.meter.kind, a.value, a.expected)  # waste and cost, or None if unknown
            if imp and imp.get("cost_inr_month"):
                monthly += imp["cost_inr_month"]
        if active:
            out.append({
                "id": "open-alerts", "level": "warn" if monthly else "info", "category": "Open problems",
                "title": f"{len(active)} unresolved alert{'s' if len(active) != 1 else ''}",
                "detail": (f"Ongoing problems (leaks, night use) are costing about Rs {monthly:,.0f} a month "
                           "until fixed.") if monthly else "Review them in the Alerts page.",
                "saving_inr_month": round(monthly) or None,
            })

    order = {"warn": 0, "info": 1, "good": 2}  # warnings first, then information, then good news
    out.sort(key=lambda t: (order[t["level"]], -(t["saving_inr_month"] or 0)))  # same level: biggest saving first
    potential = sum(t["saving_inr_month"] or 0 for t in out)  # rupees a month saved if every tip is acted on
    return {"as_of": now.isoformat(), "tips": out, "standby": standby,
            "potential_saving_inr_month": potential}
