"""Database tables.

Campus hierarchy: Building -> Floor -> Unit -> Meter -> Reading.
A reading is the consumption over one interval (normally one hour), in kWh for
electricity meters and litres for water meters.
"""
from datetime import date, datetime

from sqlalchemy import (
    Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base

# Allowed values for the text columns below, so the rest of the code uses the same spellings.
ROLES = ("resident", "manager", "admin")
METER_KINDS = ("electricity", "water")
ALERT_KINDS = ("threshold", "night", "spike", "leak")
SEVERITIES = ("low", "medium", "high", "critical")
ALERT_STATUSES = ("open", "acknowledged", "resolved")
UNIT_OF = {"electricity": "kWh", "water": "L"}  # display unit for each meter kind


class User(Base):
    """A person who can sign in: a resident, a hostel manager (warden) or the campus admin.
    Managers are tied to one building and residents to one unit; that limits what they can see.
    """
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(300))  # salted PBKDF2 hash, never the plain password
    role: Mapped[str] = mapped_column(String(20), default="resident")
    # SET NULL: deleting a building or unit keeps the user, just without that link
    building_id: Mapped[int | None] = mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"))
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    # How this person wants to hear about alerts (in-app toasts are always on).
    phone: Mapped[str | None] = mapped_column(String(20), default=None)
    notify_sms: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_email: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_min_severity: Mapped[str] = mapped_column(String(10), default="high")
    # Language picked in the app (en, hi, bn, mr, ta, te); SMS and email alerts are written in it.
    language: Mapped[str] = mapped_column(String(5), default="en")


class Building(Base):
    """A hostel or other campus building. The top of the hierarchy."""
    __tablename__ = "buildings"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    code: Mapped[str] = mapped_column(String(20))  # short name used in meter serials, e.g. "ARV"
    description: Mapped[str] = mapped_column(Text, default="")
    # cascade: deleting a building also deletes its floors (and through them units, meters, readings)
    floors: Mapped[list["Floor"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", order_by="Floor.number"
    )


class Floor(Base):
    """One floor of a building."""
    __tablename__ = "floors"
    id: Mapped[int] = mapped_column(primary_key=True)
    building_id: Mapped[int] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(120))
    building: Mapped[Building] = relationship(back_populates="floors")
    units: Mapped[list["Unit"]] = relationship(
        back_populates="floor", cascade="all, delete-orphan", order_by="Unit.name"
    )


class Unit(Base):
    """A part of a floor that has its own meters, such as a hostel wing."""
    __tablename__ = "units"
    id: Mapped[int] = mapped_column(primary_key=True)
    floor_id: Mapped[int] = mapped_column(ForeignKey("floors.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    wing: Mapped[str] = mapped_column(String(40), default="")
    occupants: Mapped[int] = mapped_column(Integer, default=1)  # people living here; used for per-person figures
    floor: Mapped[Floor] = relationship(back_populates="units")
    meters: Mapped[list["Meter"]] = relationship(
        back_populates="unit", cascade="all, delete-orphan", order_by="Meter.kind"
    )


class Meter(Base):
    """An electricity or water meter in a unit, with optional usage limits that raise alerts."""
    __tablename__ = "meters"
    id: Mapped[int] = mapped_column(primary_key=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # electricity | water
    serial: Mapped[str] = mapped_column(String(60), unique=True)
    threshold_hourly: Mapped[float | None] = mapped_column(Float)  # alert above this per hour (None = no limit)
    threshold_daily: Mapped[float | None] = mapped_column(Float)   # alert above this per day (None = no limit)
    active: Mapped[bool] = mapped_column(Boolean, default=True)  # inactive meters store readings but raise no alerts
    unit: Mapped[Unit] = relationship(back_populates="meters")


class Reading(Base):
    """Usage measured by one meter over one hour (kWh or litres)."""
    __tablename__ = "readings"
    id: Mapped[int] = mapped_column(primary_key=True)
    meter_id: Mapped[int] = mapped_column(ForeignKey("meters.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime)  # time of the reading, stored to the minute without a timezone
    value: Mapped[float] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(20), default="manual")  # manual | csv | simulator
    # indexes make the common lookups fast: one meter over a time range, and all meters over a time range
    __table_args__ = (Index("ix_readings_meter_ts", "meter_id", "ts"), Index("ix_readings_ts", "ts"))


class Alert(Base):
    """A problem found in a meter's readings (over a limit, night use, spike or leak), and how it was handled."""
    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    meter_id: Mapped[int] = mapped_column(ForeignKey("meters.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # one of ALERT_KINDS
    severity: Mapped[str] = mapped_column(String(20))  # one of SEVERITIES
    message: Mapped[str] = mapped_column(Text)
    value: Mapped[float] = mapped_column(Float)  # the reading that caused the alert
    expected: Mapped[float | None] = mapped_column(Float)  # what was normal or allowed, for comparison
    ts: Mapped[datetime] = mapped_column(DateTime)  # time of the reading that triggered it
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open -> acknowledged -> resolved
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    meter: Mapped[Meter] = relationship()


class Target(Base):
    """A saving goal: cut electricity or water use by reduction_pct between start and end.
    building_id None means the goal is for the whole campus.
    """
    __tablename__ = "targets"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(20))
    building_id: Mapped[int | None] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"))
    baseline: Mapped[float] = mapped_column(Float)          # expected usage over the period without savings
    reduction_pct: Mapped[float] = mapped_column(Float)
    start: Mapped[date] = mapped_column(Date)
    end: Mapped[date] = mapped_column(Date)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class SimFault(Base):
    """A fault the admin asked the simulator to inject (demo control)."""
    __tablename__ = "sim_faults"
    id: Mapped[int] = mapped_column(primary_key=True)
    meter_id: Mapped[int] = mapped_column(ForeignKey("meters.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20))  # night | leak | spike
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


ISSUE_CATEGORIES = ("leak", "lights_on", "appliance", "other")
ISSUE_STATUSES = ("open", "in_progress", "resolved")


class Issue(Base):
    """A problem reported by a person (e.g. 'tap running in 2nd floor washroom').

    When meter data backs it up, the matching alert is linked as evidence.
    """
    __tablename__ = "issues"
    id: Mapped[int] = mapped_column(primary_key=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), index=True)
    reported_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    category: Mapped[str] = mapped_column(String(20))
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    alert_id: Mapped[int | None] = mapped_column(ForeignKey("alerts.id", ondelete="SET NULL"))
    evidence: Mapped[str] = mapped_column(Text, default="")  # text explaining what the meter data showed
    response: Mapped[str] = mapped_column(Text, default="")  # reply from the warden or admin
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    unit: Mapped[Unit] = relationship()
    reporter: Mapped[User | None] = relationship()


# ---- notifications and service contacts ----------------------------------

CONTACT_TRADES = ("plumber", "electrician", "caretaker", "housekeeping", "other")
CHANNELS = ("sms", "email")


class Contact(Base):
    """A person who fixes things: plumber, electrician, caretaker...

    building_id None means they cover the whole campus.
    """
    __tablename__ = "contacts"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    trade: Mapped[str] = mapped_column(String(20), index=True)
    phone: Mapped[str] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(200), default=None)
    building_id: Mapped[int | None] = mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"), index=True)
    shift: Mapped[str] = mapped_column(String(60), default="")       # e.g. "9 am - 6 pm"
    notes: Mapped[str] = mapped_column(Text, default="")
    available: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    building: Mapped[Building | None] = relationship()


class Notification(Base):
    """One message sent (or attempted) by SMS or email: the outbox and its history."""
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    channel: Mapped[str] = mapped_column(String(10))                  # sms | email
    to: Mapped[str] = mapped_column(String(200))
    recipient: Mapped[str] = mapped_column(String(160), default="")    # "Ramesh Yadav (plumber)"
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12))                    # sent | demo | failed
    provider: Mapped[str] = mapped_column(String(20), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    alert_id: Mapped[int | None] = mapped_column(ForeignKey("alerts.id", ondelete="SET NULL"), index=True)
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id", ondelete="SET NULL"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))      # recipient user
    sent_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))      # None = automatic
    building_id: Mapped[int | None] = mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
