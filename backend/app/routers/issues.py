"""People report problems; the platform checks the meters to confirm them.

A report of a running tap is matched with a leak or water alert in the same unit;
'lights left on' is matched with night or electricity alerts. If no alert exists
yet, recent readings are compared with the unit's usual level for the hour.
"""
from datetime import timedelta
from statistics import median

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import current_user, staff_only
from ..models import Alert, Floor, Issue, Reading, Unit, User
from ..schemas import IssueIn, IssueUpdate
from ..services.realtime import hub
from ..services.usage import data_now

router = APIRouter(prefix="/api/issues", tags=["issues"])

MATCH = {  # category -> (meter kind, alert kinds that confirm it)
    "leak": ("water", ("leak", "spike", "threshold")),
    "lights_on": ("electricity", ("night", "threshold", "spike")),
    "appliance": ("electricity", ("spike", "threshold", "night")),
}


def issue_dict(i: Issue) -> dict:
    """Turn an Issue row into JSON for the frontend, with unit and building names.
    `verified` is True when meter data backs up the report.
    """
    u = i.unit
    return {
        "id": i.id, "unit_id": u.id, "unit_name": f"{u.floor.name} · {u.name}",
        "building_id": u.floor.building_id, "building_name": u.floor.building.name,
        "category": i.category, "description": i.description, "status": i.status,
        "alert_id": i.alert_id, "evidence": i.evidence, "verified": bool(i.evidence),
        "response": i.response, "reported_by": i.reporter.name if i.reporter else None,
        "created_at": i.created_at.isoformat() if i.created_at else None,
    }


def verify(db: Session, unit: Unit, category: str) -> tuple[int | None, str]:
    """Look in the meter data for evidence that a reported problem is real.
    Returns (id of a matching alert or None, evidence text or "" if nothing was found).
    """
    if category not in MATCH:  # for example "other": nothing to check against
        return None, ""
    meter_kind, alert_kinds = MATCH[category]
    meters = [m for m in unit.meters if m.kind == meter_kind]
    if not meters:
        return None, ""
    now = data_now(db)
    # the newest alert of a matching kind on this unit's meters in the last 24 hours
    alert = db.scalar(
        select(Alert).where(Alert.meter_id.in_([m.id for m in meters]), Alert.kind.in_(alert_kinds),
                            Alert.ts >= now - timedelta(hours=24))
        .order_by(Alert.ts.desc()).limit(1))
    if alert:
        return alert.id, f"Confirmed by meter data: {alert.message}"

    # No alert yet: compare the last 3 hours with the usual level at those hours.
    meter = meters[0]  # check the unit's first meter of the right kind
    rows = db.execute(select(Reading.ts, Reading.value).where(
        Reading.meter_id == meter.id, Reading.ts >= now - timedelta(days=7))).all()
    recent = [(t, v) for t, v in rows if t > now - timedelta(hours=3)]  # readings from the last 3 hours
    if not recent:
        return None, ""
    ratios = []
    for t, v in recent:
        # older readings taken at the same hour of the day: what is normal for that hour
        usual = [x for tt, x in rows if tt.hour == t.hour and tt < now - timedelta(hours=3)]
        if usual and median(usual) > 0:
            ratios.append(v / median(usual))  # how many times the usual level this reading is
    if ratios and min(ratios) >= 1.5:  # every recent hour at least 1.5x its usual level
        unit_of = "kWh" if meter_kind == "electricity" else "L"
        return None, (f"Supported by meter data: {meter.serial} has been {min(ratios):.1f}x above its usual "
                      f"level for the last {len(ratios)} hours ({unit_of}).")
    return None, ""


@router.post("", status_code=201)
def report_issue(body: IssueIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user. Residents always report for their own unit; wardens only in their
    building. The report is checked against meter data, saved, pushed to live dashboards and returned.
    """
    unit_id = user.unit_id if user.role == "resident" else body.unit_id  # residents: always their own unit
    if unit_id is None:
        raise HTTPException(400, "Choose the unit where the problem is")
    unit = db.get(Unit, unit_id)
    if not unit:
        raise HTTPException(404, "Unit not found")
    if user.role == "manager" and unit.floor.building_id != user.building_id:
        raise HTTPException(403, "That unit is not in your building")
    alert_id, evidence = verify(db, unit, body.category)  # look for meter evidence before saving
    issue = Issue(unit_id=unit.id, reported_by=user.id, category=body.category,
                  description=body.description.strip(), alert_id=alert_id, evidence=evidence)
    db.add(issue)
    db.commit()
    data = issue_dict(issue)
    hub.publish({"type": "issue", "issue": data})
    return data


@router.get("")
def list_issues(
    status: str | None = Query(None, pattern="^(open|in_progress|resolved|active)$"),
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """Any signed-in user. Residents see the issues they reported, wardens their building,
    admins everything. Newest first, at most 300; status "active" means not resolved.
    """
    q = select(Issue).join(Unit, Issue.unit_id == Unit.id).join(Floor, Unit.floor_id == Floor.id)
    if user.role == "resident":
        q = q.where(Issue.reported_by == user.id)
    elif user.role == "manager":
        q = q.where(Floor.building_id == user.building_id)
    if status == "active":
        q = q.where(Issue.status != "resolved")
    elif status:
        q = q.where(Issue.status == status)
    return [issue_dict(i) for i in db.scalars(q.order_by(Issue.created_at.desc(), Issue.id.desc()).limit(300))]


@router.patch("/{issue_id}")
def update_issue(issue_id: int, body: IssueUpdate, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Wardens are limited to their own building. Updates the status and reply,
    pushes the change to live dashboards and returns the issue.
    """
    issue = db.get(Issue, issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    if user.role == "manager" and issue.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "That issue is not in your building")
    issue.status = body.status
    if body.response is not None:
        issue.response = body.response
    # Fixing the reported problem also closes the alert that confirmed it.
    if body.status == "resolved" and issue.alert_id:
        alert = db.get(Alert, issue.alert_id)
        if alert and alert.status != "resolved":
            alert.status = "resolved"
            alert.note = alert.note or f"Resolved with issue #{issue.id}"
    db.commit()
    data = issue_dict(issue)
    hub.publish({"type": "issue", "issue": data, "update": True})
    return data
