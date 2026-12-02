"""Pydantic models for request bodies and responses."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Role = Literal["resident", "manager", "admin"]
MeterKind = Literal["electricity", "water"]
Scope = Literal["campus", "building", "floor", "unit", "meter"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth & users ---------------------------------------------------------
class LoginIn(BaseModel):
    email: str
    password: str


class UserOut(ORM):
    id: int
    name: str
    email: str
    role: Role
    building_id: int | None
    unit_id: int | None


class TokenOut(BaseModel):
    token: str
    user: UserOut


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6)
    role: Role = "resident"
    building_id: int | None = None
    unit_id: int | None = None

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        if "@" not in v:
            raise ValueError("Enter a valid email address")
        return v.strip().lower()


class UserUpdate(BaseModel):
    name: str | None = None
    role: Role | None = None
    building_id: int | None = None
    unit_id: int | None = None
    password: str | None = Field(default=None, min_length=6)


# ---- community ------------------------------------------------------------
class BuildingIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: str = Field(min_length=1, max_length=20)
    description: str = ""


class FloorIn(BaseModel):
    building_id: int
    number: int
    name: str = Field(min_length=1, max_length=120)


class UnitIn(BaseModel):
    floor_id: int
    name: str = Field(min_length=1, max_length=120)
    wing: str = ""
    occupants: int = Field(default=1, ge=0, le=10000)


class MeterIn(BaseModel):
    unit_id: int
    kind: MeterKind
    serial: str = Field(min_length=1, max_length=60)
    threshold_hourly: float | None = Field(default=None, gt=0)
    threshold_daily: float | None = Field(default=None, gt=0)
    active: bool = True


class MeterOut(ORM):
    id: int
    unit_id: int
    kind: MeterKind
    serial: str
    threshold_hourly: float | None
    threshold_daily: float | None
    active: bool


class UnitOut(ORM):
    id: int
    floor_id: int
    name: str
    wing: str
    occupants: int
    meters: list[MeterOut] = []


class FloorOut(ORM):
    id: int
    building_id: int
    number: int
    name: str
    units: list[UnitOut] = []


class BuildingOut(ORM):
    id: int
    name: str
    code: str
    description: str
    floors: list[FloorOut] = []


class BuildingBrief(ORM):
    id: int
    name: str
    code: str
    description: str


# ---- readings -------------------------------------------------------------
class ReadingIn(BaseModel):
    meter_id: int
    ts: datetime
    value: float = Field(ge=0)


class ReadingBatchIn(BaseModel):
    readings: list[ReadingIn] = Field(max_length=5000)
    source: Literal["manual", "csv", "simulator"] = "simulator"


class ReadingOut(ORM):
    id: int
    meter_id: int
    ts: datetime
    value: float
    source: str


# ---- alerts ---------------------------------------------------------------
class AlertOut(BaseModel):
    id: int
    meter_id: int
    meter_serial: str
    meter_kind: MeterKind
    unit_id: int
    unit_name: str
    building_id: int
    building_name: str
    kind: str
    severity: str
    message: str
    value: float
    expected: float | None
    ts: datetime
    status: str
    note: str
    created_at: datetime | None


class AlertUpdate(BaseModel):
    status: Literal["open", "acknowledged", "resolved"]
    note: str | None = None


# ---- targets --------------------------------------------------------------
class TargetIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    kind: MeterKind
    building_id: int | None = None
    baseline: float | None = Field(default=None, gt=0)  # computed from history when omitted
    reduction_pct: float = Field(gt=0, le=90)
    start: date
    end: date


class SimFaultIn(BaseModel):
    meter_id: int
    kind: Literal["night", "leak", "spike"]


class IssueIn(BaseModel):
    category: Literal["leak", "lights_on", "appliance", "other"]
    description: str = Field(min_length=3, max_length=1000)
    unit_id: int | None = None  # residents always report for their own unit


class IssueUpdate(BaseModel):
    status: Literal["open", "in_progress", "resolved"]
    response: str | None = Field(default=None, max_length=1000)
