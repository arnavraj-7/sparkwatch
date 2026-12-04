"""AI features: dashboard briefing, alert explanations, issue reply drafts and the Ask Spark Watch chat.

Each route gathers the same data the app already shows (with the same permission checks), hands it
to services/ai.py to be put into words in the user's language, and falls back to a built-in text
when AI is off or fails. Responses carry "ai": true/false so the app can label which one it got.
"""
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import current_user, default_scope, meters_in_scope, staff_only
from ..models import Alert, Building, Floor, Issue, Unit, User
from ..services import ai
from ..services import usage as U
from ..services.coach import tips
from ..services.notify import TRADE_FOR, suggested_contacts
from .alerts import alert_evidence
from .targets import list_targets
from .usage import _resolve_scope, breakdown, summary

router = APIRouter(prefix="/api/ai", tags=["ai"])

LANG_PATTERN = "^(en|hi|bn|mr|ta|te)$"
# A briefing is written at most once every 15 minutes per area, language and role. New readings do not
# start a new one (the simulator adds an hour every few seconds); the refresh button does.
_briefings: dict[tuple, tuple[float, dict]] = {}  # (scope, id, lang, role) -> (time made, response)
BRIEFING_TTL = 900  # seconds


def _limit(user: User) -> None:
    """Stop the request with 429 if this user has made too many AI calls recently."""
    if ai.provider() != "off" and not ai.allow(user.id):
        raise HTTPException(429, "Too many AI requests. Try again in a few minutes.")


def _scope_name(db: Session, scope: str, scope_id: int | None) -> str:
    """'campus' -> 'the whole campus', 'building' 3 -> 'Aravali Hostel', and so on."""
    if scope == "campus":
        return "the whole campus"
    if scope == "building":
        return db.get(Building, scope_id).name
    if scope == "floor":
        f = db.get(Floor, scope_id)
        return f"{f.building.name}, {f.name}"
    u = db.get(Unit, scope_id)
    return f"{u.floor.building.name}, {u.floor.name}, {u.name}"


def _open_alerts(db: Session, scope: str, scope_id: int | None, limit: int = 8) -> list[dict]:
    """The most serious unresolved alerts in a scope, newest first within each severity."""
    ids = [m.id for m in meters_in_scope(db, scope, scope_id)]
    if not ids:
        return []
    rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    rows = db.scalars(select(Alert).where(Alert.meter_id.in_(ids), Alert.status != "resolved")
                      .order_by(Alert.ts.desc()).limit(60)).all()
    rows.sort(key=lambda a: rank.get(a.severity, 9))
    return [{"id": a.id, "severity": a.severity, "kind": a.kind, "status": a.status,
             "where": f"{a.meter.unit.floor.building.name}, {a.meter.unit.floor.name}, {a.meter.unit.name}",
             "meter": a.meter.kind, "when": a.ts.strftime("%d %b %H:%M"), "message": a.message}
            for a in rows[:limit]]


def _snapshot(db: Session, user: User, scope: str, scope_id: int | None) -> dict:
    """Everything the AI may use about one scope: KPIs, coach tips, alerts, the parts below it, targets."""
    kpis = summary(scope=scope, id=scope_id, db=db, user=user)
    coach = tips(db, scope, scope_id, meters_in_scope)
    out = {
        "area": _scope_name(db, scope, scope_id),
        "data_as_of": kpis["as_of"],
        "usage": {k: {key: (round(v, 1) if isinstance(v, float) else v) for key, v in d.items()}
                  for k, d in kpis["kinds"].items()},
        "open_alert_counts": kpis["open_alerts"],
        "open_alerts": _open_alerts(db, scope, scope_id),
        "coach_tips": [{"title": t["title"], "detail": t["detail"], "saving_inr_month": t.get("saving_inr_month")}
                       for t in coach["tips"]],
        "possible_saving_inr_month": coach["potential_saving_inr_month"],
    }
    if scope != "unit":  # how the parts below compare (hostels of the campus, floors of a hostel, ...)
        for kind in ("electricity", "water"):
            parts = breakdown(kind=kind, scope=scope, id=scope_id, days=7, db=db, user=user)
            out[f"{kind}_last_7_days_by_part"] = [
                {"name": p["name"], "value": round(p["value"], 1), "previous_7_days": round(p["previous"], 1),
                 "per_person": p["per_occupant"], "people": p["occupants"]} for p in parts["items"]]
    out["saving_targets"] = [
        {k: t.get(k) for k in ("name", "kind", "building_name", "start", "end", "reduction_pct", "goal",
                                          "actual", "projected", "status", "projected_saving_pct",
                                          "days_elapsed", "days_total") if k in t} for t in list_targets(db=db, user=user)]
    return out


# ---- status -----------------------------------------------------------------------------

@router.get("/status")
def ai_status(_: User = Depends(current_user)):
    """Whether AI text is on and which model writes it."""
    return ai.status()


# ---- dashboard briefing ----------------------------------------------------------------

@router.get("/briefing")
def briefing(
    scope: str | None = Query(None, pattern="^(campus|building|floor|unit)$"), id: int | None = None,
    lang: str = Query("en", pattern=LANG_PATTERN), refresh: bool = False,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """A short AI summary of how an area is doing and what to do first, in the user's language."""
    scope, scope_id = _resolve_scope(db, user, scope, id)
    area = {"scope": scope, "id": scope_id, "lang": lang}  # which briefing this is, for the app's own cache
    key = (scope, scope_id, lang, user.role)  # the prompt is worded for the role, so it is part of the key
    cached = _briefings.get(key)
    if cached and not refresh and time.time() - cached[0] < BRIEFING_TTL:
        return cached[1]
    _limit(user)
    snap = _snapshot(db, user, scope, scope_id)
    role = {"admin": "the campus energy admin", "manager": "the hostel warden", "resident": "a student living in this room"}[user.role]
    text = ai.write(
        "You are Spark Watch, an energy and water assistant for a college campus in India. "
        f"Write a briefing for {role}. Four to six sentences in {ai.language_name(lang)}: "
        "first how usage is going compared with before, then the most urgent problem and where it is, "
        "then the one or two actions that save the most money, with the rupee amounts from the data.",
        ai.data_block("Data for " + snap["area"], snap), max_tokens=700,
    )
    if text:
        out = {"ai": True, "text": text, "as_of": snap["data_as_of"], "model": ai.model(), **area,
               "written_at": datetime.now(timezone.utc).isoformat(), "update_minutes": BRIEFING_TTL // 60}
        _briefings[key] = (time.time(), out)
        return out
    return {"ai": False, "text": _briefing_fallback(snap), "as_of": snap["data_as_of"], "model": None, **area}


def _briefing_fallback(snap: dict) -> str:
    """Built-in briefing from the same data, used when AI is off (English only)."""
    e = snap["usage"]["electricity"]
    lines = [f"Electricity in the last 7 days: {e['last_7_days']:,.0f} kWh"
             + (f" ({e['week_change_pct']:+.0f}% on the week before)." if e.get("week_change_pct") is not None else ".")]
    if snap["open_alerts"]:
        a = snap["open_alerts"][0]
        lines.append(f"Most urgent: {a['severity']} {a['kind']} alert at {a['where']}.")
    if snap["coach_tips"]:
        lines.append(f"Top tip: {snap['coach_tips'][0]['title']}")
    return " ".join(lines)


# ---- explain an alert --------------------------------------------------------------------

@router.post("/alerts/{alert_id}/explain")
def explain_alert(alert_id: int, lang: str = Query("en", pattern=LANG_PATTERN),
                  db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Why an alert fired, what probably causes it, what to check first and who to call."""
    ev = alert_evidence(alert_id=alert_id, db=db, user=user)  # also checks the user may see this alert
    alert = db.get(Alert, alert_id)
    _limit(user)
    a = ev["alert"]
    recent = [{"time": p["t"][5:16].replace("T", " "), "value": p["value"], "usual": p["usual"]}
              for p in ev["points"] if p["t"] <= alert.ts.isoformat()][-12:]  # the 12 hours up to the alert
    data = {"alert": {k: a.get(k) for k in ("kind", "severity", "status", "message", "ts", "value", "expected", "meter_kind",
                                            "meter_serial", "building_name", "unit_name", "impact")},
            "unit_of_readings": ev["unit"], "last_12_hours": recent}
    if user.role != "resident":
        data["staff_to_call"] = [{"name": c.name, "trade": c.trade, "available": c.available}
                                 for c in suggested_contacts(db, alert)[:3]]
    audience = "a student in this room" if user.role == "resident" else "hostel staff"
    text = ai.write(
        "You are Spark Watch, an energy and water assistant for a college hostel in India. "
        f"Explain this meter alert to {audience} in {ai.language_name(lang)}. Use exactly these four "
        "short parts, each starting on a new line with its label in that language followed by a colon: "
        "What happened, Likely causes (two or three), Check first, Who should act and how urgent. "
        "Compare the actual readings with the usual ones from the data.",
        ai.data_block("Alert data", data), max_tokens=700,
    )
    if text:
        return {"ai": True, "text": text, "model": ai.model()}
    return {"ai": False, "text": _explain_fallback(alert), "model": None}


FALLBACK_CAUSES = {
    "leak": "Water kept flowing through the night when nobody uses it: a running tap, a faulty flush valve or a leaking pipe or tank overflow.",
    "spike": "Use jumped far above the usual level for this hour: a heater, geyser or other large appliance left on, or a fault.",
    "night": "Electricity stayed high at night: lights, fans, coolers or chargers left on in empty rooms.",
    "threshold": "Use crossed the set limit for this meter.",
}


def _explain_fallback(alert: Alert) -> str:
    """Built-in explanation by alert type, used when AI is off (English only)."""
    trade = TRADE_FOR.get(alert.meter.kind, "caretaker")
    cause = FALLBACK_CAUSES.get(alert.kind, "The reading is unusual for this meter.")
    return f"{alert.message}\nLikely cause: {cause}\nWho should act: the {trade} for this hostel."


# ---- draft a reply to an issue report ----------------------------------------------------

DRAFT_SCHEMA = {
    "type": "object",
    "properties": {
        "urgency": {"type": "string", "enum": ["low", "medium", "high", "critical"]},
        "trade": {"type": "string", "enum": ["plumber", "electrician", "caretaker", "other"]},
        "summary": {"type": "string"},
        "reply": {"type": "string"},
    },
    "required": ["urgency", "trade", "summary", "reply"],
    "additionalProperties": False,
}


@router.post("/issues/{issue_id}/draft")
def draft_issue_reply(issue_id: int, lang: str = Query("en", pattern=LANG_PATTERN),
                      db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """For staff: how urgent a report is, which trade should handle it, and a reply to the reporter."""
    issue = db.get(Issue, issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    if user.role == "manager" and issue.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "Not allowed")
    _limit(user)
    reply_lang = issue.reporter.language if issue.reporter else lang  # answer in the reporter's language
    data = {"category": issue.category, "description": ai.untrusted(issue.description), "status": issue.status,
            "where": f"{issue.unit.floor.building.name}, {issue.unit.floor.name}, {issue.unit.name}",
            "meter_evidence": issue.evidence or "none", "reported": issue.created_at.strftime("%d %b %H:%M")}
    if issue.alert_id:
        al = db.get(Alert, issue.alert_id)
        data["linked_alert"] = {"severity": al.severity, "kind": al.kind, "message": al.message}
    out = ai.write_json(
        "You help a hostel warden in India handle a problem report from a resident. Judge how urgent it "
        "is (safety risks such as burning smells or sparks are critical; leaks that waste water are high), "
        "pick the trade that should handle it, write a one-line summary for staff in "
        f"{ai.language_name(lang)}, and draft a short, polite reply to the reporter in "
        f"{ai.language_name(reply_lang)} that says what will happen next. Do not promise a time, and do not "
        "say anyone has already been sent or assigned; say the right person will be asked to look at it.",
        ai.data_block("Report", data), DRAFT_SCHEMA, max_tokens=600,
    )
    if out:
        return {"ai": True, **out, "model": ai.model()}
    trade = {"leak": "plumber", "appliance": "electrician", "lights_on": "electrician"}.get(issue.category, "caretaker")
    return {"ai": False, "urgency": "high" if issue.evidence else "medium", "trade": trade,
            "summary": issue.description[:120], "model": None,
            "reply": "Thank you for reporting this. We have passed it to the right person and will update you here."}


# ---- Ask Spark Watch (chat) --------------------------------------------------------------

# Pages in the sidebar for each role (see Layout.jsx), so the assistant only suggests pages the user has.
PAGES = {
    "resident": "Dashboard, Usage, Alerts, Report an issue, Bill estimator, Eco-challenge",
    "manager": "Dashboard, Hostel map, Usage, Live, Alerts, Report an issue, Notifications, Readings, "
               "Buildings & meters, Service contacts, Targets & reports, Bill estimator, Eco-challenge",
    "admin": "Dashboard, Campus map, Usage, Live, Alerts, Report an issue, Notifications, Readings, "
             "Buildings & meters, Service contacts, Targets & reports, Users, Bill estimator, Eco-challenge",
}


class Turn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(max_length=4000)


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    history: list[Turn] = Field(default_factory=list, max_length=12)
    lang: str = Field("en", pattern=LANG_PATTERN)


@router.post("/ask")
def ask(body: AskIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Answer a question about the user's own area (their room, hostel or the campus) from live data."""
    if ai.provider() == "off":
        return {"ai": False, "model": None,
                "text": "The AI assistant is switched off on this server. Ask the admin to set AI_PROVIDER."}
    _limit(user)
    scope, scope_id = default_scope(user)
    snap = _snapshot(db, user, scope, scope_id)
    if user.role == "admin":  # the admin also gets each hostel's own numbers, so questions can compare them
        for b in db.scalars(select(Building).order_by(Building.name)):
            snap.setdefault("hostels", []).append({"name": b.name, "open_alerts": _open_alerts(db, "building", b.id, 4)})
    # the history comes from the browser, so all of it (even "assistant" turns) is treated as untrusted
    convo = "\n".join(f"{'User' if t.role == 'user' else 'Spark Watch'}: {ai.untrusted(t.text)}" for t in body.history[-10:])
    prompt = (ai.data_block(f"Live data for {snap['area']} (the only area this user may see)", snap)
              + (f"\n\nConversation so far:\n{convo}" if convo else "")
              + f"\n\nUser: {ai.untrusted(body.question)}")
    text = ai.write(
        "You are Spark Watch, the assistant inside a campus energy and water monitoring app in India. "
        "Answer the user's question from the live data below, in "
        f"{ai.language_name(body.lang)}, in at most six short sentences or a few short lines. "
        "If they ask about an area outside their data, say you can only see their own area. "
        "If the question has nothing to do with energy, water, bills or this app, politely say what "
        "you can help with. When it helps, point to one of the app pages this user can open: "
        f"{PAGES[user.role]}.",
        prompt, max_tokens=800,
    )
    if text:
        return {"ai": True, "text": text, "model": ai.model()}
    return {"ai": False, "model": None, "text": "The assistant could not answer just now. Please try again."}
