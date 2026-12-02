"""Slab-wise billing and carbon score."""
from app.services.billing import slab_bill, water_bill
from app.services.carbon import footprint, rating


def test_slab_bill_walks_each_slab():
    total, lines = slab_bill(350, slabs=[(100, 5.0), (300, 6.0), (None, 7.0)], fixed=100)
    assert [line.units for line in lines] == [100, 200, 50]
    assert total == 100 * 5 + 200 * 6 + 50 * 7 + 100


def test_slab_bill_zero_usage_is_fixed_charge_only():
    total, lines = slab_bill(0, fixed=150)
    assert total == 150 and lines == []


def test_water_bill():
    assert water_bill(2500, 20) == 50.0


def test_carbon_rating_bands():
    assert rating(2.0) == "A" and rating(3.2) == "C" and rating(9) == "E"
    fp = footprint(kwh=700, previous_kwh=800, occupants=10, days=30)
    assert fp["co2_kg"] < fp["previous_co2_kg"] and fp["rating"] == "A"

