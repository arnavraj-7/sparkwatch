"""Turn ORM rows into plain dicts for API responses and WebSocket events."""
from ..models import Alert
from .impact import alert_impact


def alert_dict(a: Alert) -> dict:
    """Flatten an Alert with its meter, unit and building names into a JSON-ready dict.
    Also adds the estimated cost (impact) so the UI can show it.
    """
    meter = a.meter
    unit = meter.unit
    building = unit.floor.building
    return {
        "id": a.id,
        "meter_id": meter.id,
        "meter_serial": meter.serial,
        "meter_kind": meter.kind,
        "unit_id": unit.id,
        "unit_name": f"{unit.floor.name} · {unit.name}",
        "building_id": building.id,
        "building_name": building.name,
        "kind": a.kind,
        "severity": a.severity,
        "message": a.message,
        "value": a.value,
        "expected": a.expected,
        "ts": a.ts.isoformat(),
        "status": a.status,
        "note": a.note or "",
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "impact": alert_impact(a.kind, meter.kind, a.value, a.expected),
    }
