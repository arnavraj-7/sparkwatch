"""Next-30-day forecast from daily totals.

Model: a straight-line trend fitted to recent daily totals, plus the average
day-of-week effect (hostels use more at weekends). Simple and explainable, which
matters more for a facility manager than squeezing out accuracy.
"""
from datetime import date, timedelta

import numpy as np


def forecast_daily(history: list[tuple[date, float]], horizon: int = 30) -> list[tuple[date, float]]:
    """Predict the next `horizon` days from a list of (day, total).
    Returns a list of (day, predicted total); empty if there is less than a week of data.
    """
    # Ignore leading empty days (meter not installed yet).
    while history and history[0][1] == 0:
        history = history[1:]
    if len(history) < 7:
        return []
    days = np.arange(len(history), dtype=float)
    values = np.array([v for _, v in history], dtype=float)
    slope, intercept = np.polyfit(days, values, 1)  # least-squares straight line: value = slope * day + intercept
    trend = slope * days + intercept

    residual = values - trend  # what the straight line could not explain
    weekday_effect = np.zeros(7)
    for wd in range(7):
        mask = np.array([d.weekday() == wd for d, _ in history])
        if mask.any():
            weekday_effect[wd] = residual[mask].mean()  # average leftover for this weekday, e.g. Sundays run higher

    last_day = history[-1][0]
    out = []
    for i in range(1, horizon + 1):
        d = last_day + timedelta(days=i)
        x = len(history) - 1 + i  # day number continues after the last known day
        # trend + weekday effect, never below zero
        out.append((d, round(max(0.0, slope * x + intercept + weekday_effect[d.weekday()]), 3)))
    return out
