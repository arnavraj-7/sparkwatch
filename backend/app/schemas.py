"""Pydantic models for request bodies and responses."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Literal types: FastAPI rejects any other value with a 422 error before our code runs.
Role = Literal["resident", "manager", "admin"]
MeterKind = Literal["electricity", "water"]
Scope = Literal["campus", "building", "floor", "unit", "meter"]


class ORM(BaseModel):
    """Base for response models that are filled straight from database objects."""
    model_config = ConfigDict(from_attributes=True)  # read fields from object attributes, not only from dicts


# ---- auth & users ---------------------------------------------------------
class LoginIn(BaseModel):
    """Login form: email and password."""
    email: str
    password: str


class UserOut(ORM):
    """A user as sent to the browser. The password hash is left out on purpose."""
    id: int
    name: str
    email: str
    role: Role
    building_id: int | None
    unit_id: int | None
    language: str = "en"


class TokenOut(BaseModel):
    """Reply to a successful login: the token to send with later requests, and who signed in."""
    token: str
    user: UserOut


class UserCreate(BaseModel):
    """Body for creating a user (admin only)."""
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6)
    role: Role = "resident"
    building_id: int | None = None
    unit_id: int | None = None

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        """Reject emails without an @, and store them trimmed and lowercase so logins match."""
        if "@" not in v:
            raise ValueError("Enter a valid email address")
        return v.strip().lower()


class UserUpdate(BaseModel):
    """Body for editing a user. Only the fields that are sent are changed."""
    name: str | None = None
    role: Role | None = None
    building_id: int | None = None
    unit_id: int | None = None
    password: str | None = Field(default=None, min_length=6)


# ---- community ------------------------------------------------------------
class BuildingIn(BaseModel):
    """Body for creating or editing a building."""
    name: str = Field(min_length=1, max_length=120)
    code: str = Field(min_length=1, max_length=20)
    description: str = ""


class FloorIn(BaseModel):
    """Body for adding a floor to a building."""
    building_id: int
    number: int
    name: str = Field(min_length=1, max_length=120)


class UnitIn(BaseModel):
    """Body for adding a unit (for example a wing) to a floor."""
    floor_id: int
    name: str = Field(min_length=1, max_length=120)
    wing: str = ""
    occupants: int = Field(default=1, ge=0, le=10000)


class MeterIn(BaseModel):
    """Body for adding or editing a meter, with optional hourly and daily usage limits."""
    unit_id: int
    kind: MeterKind
    serial: str = Field(min_length=1, max_length=60)
    threshold_hourly: float | None = Field(default=None, gt=0)  # gt=0: a limit, if given, must be above zero
    threshold_daily: float | None = Field(default=None, gt=0)
    active: bool = True


class MeterOut(ORM):
    """A meter as sent to the browser."""
    id: int
    unit_id: int
    kind: MeterKind
    serial: str
    threshold_hourly: float | None
    threshold_daily: float | None
    active: bool


class UnitOut(ORM):
    """A unit with its meters."""
    id: int
    floor_id: int
    name: str
    wing: str
    occupants: int
    meters: list[MeterOut] = []


class FloorOut(ORM):
    """A floor with its units."""
    id: int
    building_id: int
    number: int
    name: str
    units: list[UnitOut] = []


class BuildingOut(ORM):
    """A building with its whole tree of floors, units and meters."""
    id: int
    name: str
    code: str
    description: str
    floors: list[FloorOut] = []


class BuildingBrief(ORM):
    """A building without its floors, for short lists."""
    id: int
    name: str
    code: str
    description: str


# ---- readings -------------------------------------------------------------
class ReadingIn(BaseModel):
    """One meter reading sent to the API: which meter, when, and how much was used."""
    meter_id: int
    ts: datetime
    value: float = Field(ge=0)  # usage can be zero but never negative


class ReadingBatchIn(BaseModel):
    """Many readings in one request, as sent by the live simulator."""
    readings: list[ReadingIn] = Field(max_length=5000)  # cap the size so one request cannot overload the server
    source: Literal["manual", "csv", "simulator"] = "simulator"


class ReadingOut(ORM):
    """A stored reading as sent to the browser."""
    id: int
    meter_id: int
    ts: datetime
    value: float
    source: str


# ---- alerts ---------------------------------------------------------------
class AlertOut(BaseModel):
    """An alert with the meter, unit and building names added, so the page does not need extra requests."""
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
    """Body for changing an alert's status, with an optional note on what was done."""
    status: Literal["open", "acknowledged", "resolved"]
    note: str | None = None


# ---- targets --------------------------------------------------------------
class TargetIn(BaseModel):
    """Body for creating a saving target. building_id None means the whole campus."""
    name: str = Field(min_length=1, max_length=160)
    kind: MeterKind
    building_id: int | None = None
    baseline: float | None = Field(default=None, gt=0)  # computed from history when omitted
    reduction_pct: float = Field(gt=0, le=90)  # percent to save, between 0 and 90
    start: date
    end: date


class SimFaultIn(BaseModel):
    """Body for asking the simulator to inject a fault into one meter (demo control)."""
    meter_id: int
    kind: Literal["night", "leak", "spike"]


class IssueIn(BaseModel):
    """Body for reporting a problem, such as a leaking tap or lights left on."""
    category: Literal["leak", "lights_on", "appliance", "other"]
    description: str = Field(min_length=3, max_length=1000)
    unit_id: int | None = None  # residents always report for their own unit


class IssueUpdate(BaseModel):
    """Body for changing an issue's status, with an optional reply to the person who reported it."""
    status: Literal["open", "in_progress", "resolved"]
    response: str | None = Field(default=None, max_length=1000)
