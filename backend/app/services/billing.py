"""Slab-wise bill estimation.

Each unit (wing) is billed separately, like one domestic connection (slabs apply per connection),
then summed for a floor, building or campus.

The electricity tariff is the official Uttar Pradesh rate for FY 2026-27: UPPCL public notice of the
rate schedule approved by UPERC (tariff order of 2 July 2026), category LMV-1 domestic, urban
("other metered domestic consumers", not lifeline). The app shows it locked; update it here when
UPERC issues a new order.
"""
from dataclasses import dataclass

TARIFF_SOURCE = ("UPPCL public notice for FY 2026-27, under the UPERC tariff order of 2 July 2026. "
                 "Category LMV-1: domestic, urban, metered.")
DEFAULT_ELECTRICITY_SLABS = [  # (units a month up to, rupees per kWh); None = everything above
    (100, 5.50),
    (150, 5.50),
    (300, 6.00),
    (None, 6.50),
]
FIXED_CHARGE_PER_KW = 110.0         # rupees per kW of sanctioned load per month (LMV-1 urban)
ASSUMED_LOAD_KW = 6                 # sanctioned load we assume per wing (peak use is about 5.5 kW)
DEFAULT_FIXED_CHARGE = FIXED_CHARGE_PER_KW * ASSUMED_LOAD_KW  # rupees per connection per month
DEFAULT_WATER_RATE_PER_KL = 22.0    # rupees per 1000 litres (example: water is not billed by UPPCL)


@dataclass
class SlabLine:
    """One row of a bill: a slab label, units billed in it, the rate and the amount."""
    label: str
    units: float
    rate: float
    amount: float


def slab_bill(kwh: float, slabs=DEFAULT_ELECTRICITY_SLABS, fixed: float = DEFAULT_FIXED_CHARGE):
    """Energy charge for one connection, slab by slab. Returns (total, lines)."""
    lines, remaining, lower = [], max(kwh, 0.0), 0.0
    for upto, rate in slabs:
        if remaining <= 0:
            break
        width = remaining if upto is None else min(remaining, upto - lower)  # units that fall inside this slab
        if width > 0:
            label = f"{lower:.0f}+ kWh" if upto is None else f"{lower:.0f}-{upto:.0f} kWh"
            lines.append(SlabLine(label, round(width, 2), rate, round(width * rate, 2)))
            remaining -= width
        if upto is not None:
            lower = upto
    energy = sum(line.amount for line in lines)
    return round(energy + fixed, 2), lines


def water_bill(litres: float, rate_per_kl: float = DEFAULT_WATER_RATE_PER_KL) -> float:
    """Water charge: litres converted to kilolitres (1000 L) times the rate. Returns rupees."""
    return round(max(litres, 0.0) / 1000 * rate_per_kl, 2)


def estimate(unit_usage: dict[int, float], kind: str, slabs=None, fixed=None, water_rate=None) -> dict:
    """Bill for a set of units. `unit_usage` maps unit id -> monthly usage (kWh or litres)."""
    slabs = slabs or DEFAULT_ELECTRICITY_SLABS
    fixed = DEFAULT_FIXED_CHARGE if fixed is None else fixed
    water_rate = DEFAULT_WATER_RATE_PER_KL if water_rate is None else water_rate
    if kind == "water":  # water has a flat rate, so all units are added up and billed once
        total_litres = sum(unit_usage.values())
        return {"total": water_bill(total_litres, water_rate), "usage": round(total_litres, 1),
                "lines": [{"label": "Water", "units": round(total_litres / 1000, 2), "rate": water_rate,
                           "amount": water_bill(total_litres, water_rate)}]}
    # Electricity: each unit (room) gets its own slab bill and fixed charge, then the lines are merged.
    total, merged = 0.0, {}
    for usage in unit_usage.values():
        bill, lines = slab_bill(usage, slabs, fixed)
        total += bill
        for line in lines:
            m = merged.setdefault(line.label, {"label": line.label, "units": 0.0, "rate": line.rate, "amount": 0.0})
            m["units"] = round(m["units"] + line.units, 2)
            m["amount"] = round(m["amount"] + line.amount, 2)
    fixed_total = round(fixed * len(unit_usage), 2)
    lines = list(merged.values()) + [{"label": f"Fixed charge x {len(unit_usage)}", "units": len(unit_usage),
                                      "rate": fixed, "amount": fixed_total}]
    return {"total": round(total, 2), "usage": round(sum(unit_usage.values()), 1), "lines": lines}
