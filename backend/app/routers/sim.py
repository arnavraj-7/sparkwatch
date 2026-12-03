"""Demo controls: start or stop the meter simulator, and ask it to inject a fault (it polls this list)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import admin_only
from ..models import Meter, SimFault, User
from ..schemas import SimFaultIn
from ..services import simulator as runner

router = APIRouter(prefix="/api/sim", tags=["simulator"])

VALID = {"night": "electricity", "spike": None, "leak": "water"}  # fault kind -> meter kind it needs (None = any)


def _out(f: SimFault, db: Session) -> dict:
    """Turn a fault row into JSON, with the meter's serial and kind for display."""
    m = db.get(Meter, f.meter_id)
    return {"id": f.id, "meter_id": f.meter_id, "kind": f.kind, "active": f.active,
            "meter_serial": m.serial if m else None, "meter_kind": m.kind if m else None,
            "created_at": f.created_at.isoformat() if f.created_at else None}


@router.get("/faults")
def list_faults(db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Returns the faults that are switched on. The simulator polls this list."""
    return [_out(f, db) for f in db.scalars(select(SimFault).where(SimFault.active.is_(True)))]


@router.post("/faults", status_code=201)
def add_fault(body: SimFaultIn, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Asks the simulator to start a fault (night use, spike or leak) on one meter.
    Returns the new fault, or 400 if the fault does not fit the meter kind.
    """
    meter = db.get(Meter, body.meter_id)
    if not meter:
        raise HTTPException(404, "Meter not found")
    need = VALID[body.kind]
    if need and meter.kind != need:
        raise HTTPException(400, f"A {body.kind} fault needs a {need} meter")
    f = SimFault(meter_id=meter.id, kind=body.kind, active=True)
    db.add(f)
    db.commit()
    return _out(f, db)


@router.delete("/faults/{fault_id}", status_code=204)
def clear_fault(fault_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Switches a fault off."""
    f = db.get(SimFault, fault_id)
    if not f:
        raise HTTPException(404, "Fault not found")
    f.active = False  # the row is kept; the simulator only reads active faults
    db.commit()


# ---- run the simulator inside the server ----------------------------------------------------

class SimStart(BaseModel):
    interval: float = Field(5, ge=1, le=60)  # real seconds per simulated hour


@router.get("/status")
def sim_status(_=Depends(admin_only)):
    """Admin. Whether the built-in simulator is running, its speed and how far it got."""
    return runner.status()


@router.post("/start")
def sim_start(body: SimStart, user: User = Depends(admin_only)):
    """Admin. Start the simulator inside the server (the Live page's Start button)."""
    return runner.start(user.id, body.interval)


@router.post("/stop")
def sim_stop(_=Depends(admin_only)):
    """Admin. Stop the built-in simulator after the hour it is sending."""
    return runner.stop()
