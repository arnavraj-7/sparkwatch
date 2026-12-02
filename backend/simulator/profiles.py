"""Realistic hourly usage for a hostel unit, plus injectable faults.

Numbers are per occupant per hour and shaped like a student hostel:
low at night, a morning peak, quiet while classes run, a big evening peak.
Weekends are busier during the day. Used by both the live simulator and the seed script.
"""
import random
from datetime import datetime

# kWh per occupant per hour, by hour of day
ELECTRICITY = [0.08, 0.08, 0.075, 0.075, 0.075, 0.08,      # 00-05
               0.14, 0.18, 0.16,                           # 06-08 morning
               0.07, 0.065, 0.065, 0.08, 0.07, 0.065, 0.07, 0.08,  # 09-16 classes
               0.13, 0.17,                                 # 17-18
               0.22, 0.24, 0.24, 0.22, 0.15]               # 19-23 evening
ELECTRICITY_WEEKEND_DAY = 0.13                             # 09-16 on Sat/Sun

# litres per occupant per hour
WATER = [0.3, 0.25, 0.25, 0.25, 0.3, 1.5,                   # 00-05
         8.0, 9.5, 6.0,                                     # 06-08 showers
         2.5, 2.0, 2.5, 4.0, 3.5, 2.0, 2.0, 2.5,           # 09-16
         3.0, 4.0, 4.5, 4.0, 3.5, 2.5, 1.0]                # 17-23

NIGHT_FAULT_KWH_PER_OCCUPANT = 0.2   # lights, ACs or a heater left running
LEAK_LITRES_PER_HOUR = 45.0          # a running cistern / leaking pipe
SPIKE_FACTOR = 6.0                   # a spike makes the reading six times its normal size


def expected(kind: str, occupants: int, ts: datetime) -> float:
    """Normal usage for a unit in the hour starting at `ts`, before any random noise or faults.
    Returns kWh for electricity or litres for water.
    """
    if kind == "electricity":
        per = ELECTRICITY[ts.hour]
        if ts.weekday() >= 5 and 9 <= ts.hour <= 16:  # weekday() 5 and 6 are Saturday and Sunday
            per = ELECTRICITY_WEEKEND_DAY
    else:
        per = WATER[ts.hour] * (1.15 if ts.weekday() >= 5 else 1.0)  # 15% more water at weekends
    return per * max(occupants, 1)  # treat an empty unit as one person so usage is never exactly zero


def sample(kind: str, occupants: int, ts: datetime, rng: random.Random,
           faults: set[str] = frozenset(), drift: float = 1.0) -> float:
    """One hourly reading. `drift` lets the seed script show slow improvement over time."""
    base = expected(kind, occupants, ts) * drift
    # random factor around 1.0; water varies more from hour to hour than electricity
    noise = rng.gauss(1.0, 0.12 if kind == "electricity" else 0.25)
    value = max(0.0, base * noise)
    if "night" in faults and kind == "electricity":
        value += NIGHT_FAULT_KWH_PER_OCCUPANT * max(occupants, 1)
    if "leak" in faults and kind == "water":
        value += LEAK_LITRES_PER_HOUR * rng.uniform(0.9, 1.1)
    if "spike" in faults:
        value *= SPIKE_FACTOR
    return round(value, 3)
