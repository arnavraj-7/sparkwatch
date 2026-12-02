"""Campus structure: buildings, floors, units and meters."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import admin_only, current_user, staff_only
from ..models import Building, Floor, Meter, Unit, User
from ..schemas import (
    BuildingBrief, BuildingIn, BuildingOut, FloorIn, FloorOut, MeterIn, MeterOut, UnitIn, UnitOut,
)

router = APIRouter(prefix="/api", tags=["community"])


def _commit(db: Session):
    """Save changes. A duplicate name or serial becomes a clear 409 reply instead of a server error."""
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(409, "That conflicts with an existing record (duplicate name or serial?)") from e


def _get(db: Session, model, obj_id: int, label: str):
    """Fetch a row by id, or raise 404 with a readable message such as "Floor not found"."""
    obj = db.get(model, obj_id)
    if not obj:
        raise HTTPException(404, f"{label} not found")
    return obj


# ---- read -----------------------------------------------------------------
@router.get("/community", response_model=list[BuildingOut])
def community_tree(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Full hierarchy. Managers and residents only get their own building."""
    q = select(Building).options(
        selectinload(Building.floors).selectinload(Floor.units).selectinload(Unit.meters)
    ).order_by(Building.name)
    if user.role != "admin":
        q = q.where(Building.id == user.building_id)
    buildings = list(db.scalars(q))
    if user.role == "resident":
        # Residents only see their own unit inside their building.
        out = []
        for b in buildings:
            data = BuildingOut.model_validate(b).model_dump()
            data["floors"] = [
                # keep only the floor that holds the resident's unit, and only that unit on it
                {**f, "units": [u for u in f["units"] if u["id"] == user.unit_id]}
                for f in data["floors"] if any(u["id"] == user.unit_id for u in f["units"])
            ]
            out.append(data)
        return out
    return buildings


@router.get("/buildings", response_model=list[BuildingBrief])
def list_buildings(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user. Admins get every building, everyone else only their own."""
    q = select(Building).order_by(Building.name)
    if user.role != "admin":
        q = q.where(Building.id == user.building_id)
    return list(db.scalars(q))


@router.get("/meters")
def list_meters(
    search: str = "", kind: str | None = None, building_id: int | None = None,
    db: Session = Depends(get_db), user: User = Depends(staff_only),
):
    """Flat meter list with location names, for pickers and the readings page."""
    q = select(Meter, Unit, Floor, Building).join(Unit, Meter.unit_id == Unit.id) \
        .join(Floor, Unit.floor_id == Floor.id).join(Building, Floor.building_id == Building.id)
    if user.role == "manager":  # wardens only see their own building
        q = q.where(Building.id == user.building_id)
    if building_id:
        q = q.where(Building.id == building_id)
    if kind:
        q = q.where(Meter.kind == kind)
    if search:
        like = f"%{search.lower()}%"  # % matches any text, so the search words can be anywhere
        # look in the serial and every location name; ilike ignores upper/lower case
        q = q.where(or_(Meter.serial.ilike(like), Unit.name.ilike(like), Floor.name.ilike(like),
                        Building.name.ilike(like)))
    q = q.order_by(Building.name, Floor.number, Unit.name, Meter.kind)
    return [
        {
            **MeterOut.model_validate(m).model_dump(),
            "unit_name": u.name, "floor_name": f.name, "building_id": b.id, "building_name": b.name,
            "label": f"{b.name} · {f.name} · {u.name} ({m.kind})",
        }
        for m, u, f, b in db.execute(q).all()
    ]


# ---- buildings ------------------------------------------------------------
@router.post("/buildings", response_model=BuildingBrief, status_code=201)
def create_building(body: BuildingIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Creates a building and returns it."""
    b = Building(**body.model_dump())
    db.add(b)
    _commit(db)
    return b


@router.put("/buildings/{building_id}", response_model=BuildingBrief)
def update_building(building_id: int, body: BuildingIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Replaces a building's details with the ones sent."""
    b = _get(db, Building, building_id, "Building")
    for k, v in body.model_dump().items():
        setattr(b, k, v)
    _commit(db)
    return b


@router.delete("/buildings/{building_id}", status_code=204)
def delete_building(building_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Deletes a building and everything in it (floors, units, meters, readings)."""
    db.delete(_get(db, Building, building_id, "Building"))
    _commit(db)


# ---- floors ---------------------------------------------------------------
@router.post("/floors", response_model=FloorOut, status_code=201)
def create_floor(body: FloorIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Adds a floor to an existing building (404 if the building is missing)."""
    _get(db, Building, body.building_id, "Building")
    f = Floor(**body.model_dump())
    db.add(f)
    _commit(db)
    return f


@router.put("/floors/{floor_id}", response_model=FloorOut)
def update_floor(floor_id: int, body: FloorIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Updates a floor; changing building_id moves it to another building."""
    f = _get(db, Floor, floor_id, "Floor")
    _get(db, Building, body.building_id, "Building")
    for k, v in body.model_dump().items():
        setattr(f, k, v)
    _commit(db)
    return f


@router.delete("/floors/{floor_id}", status_code=204)
def delete_floor(floor_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Deletes a floor and the units and meters on it."""
    db.delete(_get(db, Floor, floor_id, "Floor"))
    _commit(db)


# ---- units ----------------------------------------------------------------
@router.post("/units", response_model=UnitOut, status_code=201)
def create_unit(body: UnitIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Adds a unit to an existing floor (404 if the floor is missing)."""
    _get(db, Floor, body.floor_id, "Floor")
    u = Unit(**body.model_dump())
    db.add(u)
    _commit(db)
    return u


@router.put("/units/{unit_id}", response_model=UnitOut)
def update_unit(unit_id: int, body: UnitIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Updates a unit; changing floor_id moves it to another floor."""
    u = _get(db, Unit, unit_id, "Unit")
    _get(db, Floor, body.floor_id, "Floor")
    for k, v in body.model_dump().items():
        setattr(u, k, v)
    _commit(db)
    return u


@router.delete("/units/{unit_id}", status_code=204)
def delete_unit(unit_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Deletes a unit and its meters."""
    db.delete(_get(db, Unit, unit_id, "Unit"))
    _commit(db)


# ---- meters ---------------------------------------------------------------
@router.post("/meters", response_model=MeterOut, status_code=201)
def create_meter(body: MeterIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Adds a meter to an existing unit (404 if the unit is missing)."""
    _get(db, Unit, body.unit_id, "Unit")
    m = Meter(**body.model_dump())
    db.add(m)
    _commit(db)
    return m


@router.put("/meters/{meter_id}", response_model=MeterOut)
def update_meter(meter_id: int, body: MeterIn, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Admins can change anything; managers can tune meters in their own building."""
    m = _get(db, Meter, meter_id, "Meter")
    if user.role == "manager" and m.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "Managers can only edit meters in their own building")
    if user.role == "manager" and body.unit_id != m.unit_id:
        raise HTTPException(403, "Only admins can move a meter to another unit")
    _get(db, Unit, body.unit_id, "Unit")
    for k, v in body.model_dump().items():
        setattr(m, k, v)
    _commit(db)
    return m


@router.delete("/meters/{meter_id}", status_code=204)
def delete_meter(meter_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Deletes a meter and its readings."""
    db.delete(_get(db, Meter, meter_id, "Meter"))
    _commit(db)
