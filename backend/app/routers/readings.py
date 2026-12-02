"""Reading entry: manual form, batch (simulator) and CSV upload."""
import csv
import io
from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import check_scope, current_user, staff_only
from ..models import Meter, Reading, User
from ..schemas import ReadingBatchIn, ReadingIn, ReadingOut
from ..services.ingest import ingest
from ..services.serialize import alert_dict
from ..services.usage import data_now

router = APIRouter(prefix="/api/readings", tags=["readings"])

MAX_CSV_BYTES = 5 * 1024 * 1024
TIME_FORMATS = ("%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S",
                "%d/%m/%Y %H:%M", "%d-%m-%Y %H:%M")


def _meter_for(db: Session, user: User, meter_id: int) -> Meter:
    meter = db.get(Meter, meter_id)
    if not meter:
        raise HTTPException(404, f"Meter {meter_id} not found")
    if user.role == "manager" and meter.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "Managers can only add readings for their own building")
    return meter


def _result(res) -> dict:
    return {
        "accepted": len(res.readings),
        "duplicates": len(res.duplicates),
        "alerts": [alert_dict(a) for a in res.alerts],
    }


@router.post("", status_code=201)
def add_reading(body: ReadingIn, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    meter = _meter_for(db, user, body.meter_id)
    res = ingest(db, [(meter, body.ts, body.value)], source="manual")
    if res.duplicates:
        raise HTTPException(409, "A reading for this meter at this time already exists")
    return _result(res)


@router.post("/batch", status_code=201)
def add_batch(body: ReadingBatchIn, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    items = [(_meter_for(db, user, r.meter_id), r.ts, r.value) for r in body.readings]
    return _result(ingest(db, items, source=body.source))


def _parse_ts(raw: str) -> datetime:
    raw = raw.strip()
    for fmt in TIME_FORMATS:
        try:
            return datetime.strptime(raw, fmt)
        except ValueError:
            pass
    return datetime.fromisoformat(raw)


@router.post("/csv", status_code=201)
async def upload_csv(
    file: UploadFile = File(...), dry_run: bool = Query(False),
    db: Session = Depends(get_db), user: User = Depends(staff_only),
):
    """Columns: meter_serial (or meter_id), timestamp, value. Bad rows are reported, good rows imported.

    With dry_run=true nothing is saved; the response shows what would happen.
    """
    raw = await file.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(413, "CSV is larger than 5 MB")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise HTTPException(400, "File is not UTF-8 text") from e

    reader = csv.DictReader(io.StringIO(text))
    headers = {h.strip().lower() for h in (reader.fieldnames or [])}
    if not ({"meter_serial", "meter_id"} & headers) or not {"timestamp", "value"} <= headers:
        raise HTTPException(400, "CSV needs columns: meter_serial (or meter_id), timestamp, value")

    meters_by_serial = {m.serial.lower(): m for m in db.scalars(select(Meter))}
    meters_by_id = {m.id: m for m in meters_by_serial.values()}
    items, errors = [], []
    for line_no, row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
        try:
            if row.get("meter_serial"):
                meter = meters_by_serial.get(row["meter_serial"].lower())
            else:
                meter = meters_by_id.get(int(row.get("meter_id") or 0))
            if not meter:
                raise ValueError("unknown meter")
            if user.role == "manager" and meter.unit.floor.building_id != user.building_id:
                raise ValueError("meter is not in your building")
            ts = _parse_ts(row["timestamp"])
            value = float(row["value"])
            if value < 0:
                raise ValueError("value cannot be negative")
            items.append((meter, ts, value))
        except (ValueError, KeyError) as e:
            errors.append({"row": line_no, "error": str(e) or "invalid row", "data": row})

    if dry_run:
        return {"valid": len(items), "errors": errors[:200], "error_count": len(errors), "dry_run": True}

    res = ingest(db, items, source="csv")
    return {**_result(res), "errors": errors[:200], "error_count": len(errors)}


@router.get("/template.csv", response_class=PlainTextResponse)
def csv_template(db: Session = Depends(get_db), _=Depends(staff_only)):
    serial = db.scalar(select(Meter.serial).limit(1)) or "HOSTEL-A-F1-EAST-E"
    now = data_now(db)
    return (
        "meter_serial,timestamp,value\n"
        f"{serial},{now:%Y-%m-%d} 06:00,4.2\n"
        f"{serial},{now:%Y-%m-%d} 07:00,5.1\n"
    )


@router.get("", response_model=list[ReadingOut])
def recent_readings(
    meter_id: int | None = None, limit: int = Query(50, le=500),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    q = select(Reading).order_by(Reading.ts.desc(), Reading.id.desc()).limit(limit)
    if meter_id:
        check_scope(db, user, "meter", meter_id)
        q = q.where(Reading.meter_id == meter_id)
    elif user.role != "admin":
        raise HTTPException(400, "Choose a meter")
    return list(db.scalars(q))


@router.get("/latest-ts")
def latest_ts(db: Session = Depends(get_db), _=Depends(current_user)):
    return {"ts": data_now(db).isoformat()}
