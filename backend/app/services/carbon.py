"""Carbon footprint from electricity use.

The emission factor is an approximation of India's grid average from the Central
Electricity Authority's CO2 Baseline Database; update it when CEA publishes a new
version. The A-E rating bands are our own benchmark for hostels, not an official scale.
"""
GRID_EMISSION_FACTOR = 0.71   # kg CO2 per kWh (approximate, CEA)

# kWh per occupant per day -> rating
RATING_BANDS = [(2.5, "A"), (3.0, "B"), (3.5, "C"), (4.5, "D"), (float("inf"), "E")]


def co2_kg(kwh: float) -> float:
    """Kilograms of CO2 released to produce this many kWh of grid electricity."""
    return round(kwh * GRID_EMISSION_FACTOR, 1)


def rating(kwh_per_occupant_day: float) -> str:
    """Letter grade A (best) to E for a given kWh per occupant per day."""
    for limit, grade in RATING_BANDS:
        if kwh_per_occupant_day <= limit:
            return grade
    return "E"


def footprint(kwh: float, previous_kwh: float, occupants: int, days: int) -> dict:
    """Carbon summary for a period: kWh, CO2, change from the previous period and a per-person rating.
    Returns a dict ready to send as JSON.
    """
    # per person per day, so hostels of different sizes can be compared
    per_day = kwh / days / occupants if occupants and days else 0.0
    return {
        "kwh": round(kwh, 1),
        "co2_kg": co2_kg(kwh),
        "previous_co2_kg": co2_kg(previous_kwh),
        "co2_change_kg": round(co2_kg(kwh) - co2_kg(previous_kwh), 1),
        "kwh_per_occupant_day": round(per_day, 2),
        "co2_per_occupant_day_kg": round(per_day * GRID_EMISSION_FACTOR, 2),
        "rating": rating(per_day),
        "emission_factor": GRID_EMISSION_FACTOR,
        "bands": [{"max": None if limit == float("inf") else limit, "grade": g} for limit, g in RATING_BANDS],
    }
