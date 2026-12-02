"""What an anomaly costs: wasted kWh or litres, rupees and CO2.

Puts every alert in terms people act on ("this leak wastes about Rs 24 a day").
Uses the top slab of the example tariff as the marginal price of a wasted unit.
"""
from . import billing, carbon

NIGHT_HOURS_PER_DAY = 5


def marginal_rate(kind: str) -> float:
    if kind == "electricity":
        return billing.DEFAULT_ELECTRICITY_SLABS[-1][1]           # Rs per kWh
    return billing.DEFAULT_WATER_RATE_PER_KL / 1000                # Rs per litre


def alert_impact(alert_kind: str, meter_kind: str, value: float, expected: float | None) -> dict | None:
    if expected is None:
        return None
    excess = max(value - expected, 0.0)
    if excess <= 0:
        return None
    if alert_kind == "leak":
        waste, period = excess * 24, "day"                         # a leak runs all day
    elif alert_kind == "night":
        waste, period = excess * NIGHT_HOURS_PER_DAY, "night"      # repeats every night if not fixed
    else:
        waste, period = excess, "event"
    unit = "kWh" if meter_kind == "electricity" else "L"
    out = {
        "waste": round(waste, 1), "unit": unit, "period": period,
        "cost_inr": round(waste * marginal_rate(meter_kind), 1),
        "co2_kg": round(carbon.co2_kg(waste), 1) if meter_kind == "electricity" else None,
    }
    if period in ("day", "night"):
        out["cost_inr_month"] = round(out["cost_inr"] * 30, 0)
    return out
