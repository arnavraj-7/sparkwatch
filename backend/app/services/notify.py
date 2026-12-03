"""Send alerts outside the app: SMS and email, to wardens, admins and service staff.

Providers are picked with environment variables, so the code never changes:

    SMS_PROVIDER=demo        (default) nothing leaves the server; messages are logged in the outbox
    SMS_PROVIDER=twilio      TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
    SMS_PROVIDER=fast2sms    FAST2SMS_API_KEY            (Indian numbers)
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM   email; without SMTP_HOST email is demo too
    APP_URL                  link put in messages (default http://localhost:8000)

Every attempt is stored as a Notification row (sent / demo / failed), which is the outbox the UI shows.

Automatic alerts: whenever a new high or critical alert is committed to the database, the
building's warden and the admins are told on the channels they switched on (see `_after_commit`).
"""
import base64
import json
import os
import re
import smtplib
import threading
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from email.message import EmailMessage

from sqlalchemy import event, or_, select
from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..models import Alert, Contact, Notification, User
from . import messages as M
from .impact import alert_impact

SEVERITY_RANK = {"low": 0, "medium": 1, "high": 2, "critical": 3}  # bigger number = more serious
AUTO_MIN_SEVERITY = "high"          # automatic SMS/email only for high and critical alerts
AUTO_MAX_AGE = timedelta(days=2)    # don't text people about old alerts (e.g. history loaded by the seed)
TRADE_FOR = {"water": "plumber", "electricity": "electrician"}  # which kind of service staff fixes each meter kind



def sms_provider() -> str:
    """Which SMS service to use, from the SMS_PROVIDER setting ("demo" if it is not set)."""
    return os.getenv("SMS_PROVIDER", "demo").lower()


def email_live() -> bool:
    """True if an SMTP server is set up, so emails are really sent."""
    return bool(os.getenv("SMTP_HOST"))


def status() -> dict:
    """Which SMS and email providers are active and whether they really send.
    Shown on the notification settings page.
    """
    return {"sms_provider": sms_provider(), "sms_live": sms_provider() != "demo",
            "email_provider": "smtp" if email_live() else "demo", "email_live": email_live()}


def normalise_phone(raw: str) -> str:
    """'98765 43210' -> '+919876543210'. Keeps numbers that already have a country code."""
    digits = re.sub(r"[^\d+]", "", raw or "")  # keep only digits and a leading +
    if digits.startswith("+"):
        return digits
    digits = digits.lstrip("0")  # drop the leading 0 people often type
    return f"+91{digits}" if len(digits) == 10 else f"+{digits}"  # 10 digits is an Indian mobile number, so add +91


# ---- providers --------------------------------------------------------------

def _post(url: str, data: dict | None = None, headers: dict | None = None, body: bytes | None = None) -> None:
    """Send an HTTP POST request and raise an error if it does not succeed.
    Uses only the standard library, so no extra package is needed.
    """
    # send `body` as it is if given (JSON), otherwise encode `data` as form fields
    payload = body if body is not None else urllib.parse.urlencode(data or {}).encode()
    req = urllib.request.Request(url, data=payload, headers=headers or {}, method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        if resp.status >= 300:  # anything other than a 2xx success counts as a failure
            raise RuntimeError(f"HTTP {resp.status}")


def send_sms(to: str, text: str) -> tuple[str, str, str]:
    """Returns (status, provider, error)."""
    provider = sms_provider()
    if provider == "demo":  # demo mode: nothing is sent, the outbox still records it
        return "demo", "demo", ""
    try:
        number = normalise_phone(to)
        if provider == "twilio":
            sid, token = os.environ["TWILIO_ACCOUNT_SID"], os.environ["TWILIO_AUTH_TOKEN"]
            auth = base64.b64encode(f"{sid}:{token}".encode()).decode()  # HTTP basic auth: id and token
            _post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                  {"To": number, "From": os.environ["TWILIO_FROM"], "Body": text},
                  {"Authorization": f"Basic {auth}"})
        elif provider == "fast2sms":
            # Fast2SMS wants the 10-digit number without the +91
            _post("https://www.fast2sms.com/dev/bulkV2",
                  body=json.dumps({"route": "q", "message": text, "numbers": number[-10:]}).encode(),
                  headers={"authorization": os.environ["FAST2SMS_API_KEY"], "Content-Type": "application/json"})
        else:
            return "failed", provider, f"Unknown SMS_PROVIDER '{provider}'"
        return "sent", provider, ""
    except Exception as e:  # network errors, bad keys, rejected numbers
        return "failed", provider, str(e)[:300]


def send_email(to: str, subject: str, text: str) -> tuple[str, str, str]:
    """Send one email over SMTP. Returns (status, provider, error), like send_sms.
    Without SMTP_HOST nothing is sent and the status is "demo".
    """
    if not email_live():
        return "demo", "demo", ""
    try:
        msg = EmailMessage()
        msg["From"] = os.getenv("SMTP_FROM", os.getenv("SMTP_USER", "sparkwatch@localhost"))
        msg["To"], msg["Subject"] = to, subject
        msg.set_content(text)
        with smtplib.SMTP(os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "587")), timeout=10) as s:
            s.starttls()  # encrypt the connection before logging in
            if os.getenv("SMTP_USER"):
                s.login(os.environ["SMTP_USER"], os.getenv("SMTP_PASSWORD", ""))
            s.send_message(msg)
        return "sent", "smtp", ""
    except Exception as e:
        return "failed", "smtp", str(e)[:300]


def deliver(db: Session, channel: str, to: str, message: str, *, subject: str = "Spark Watch alert",
            recipient: str = "", alert_id: int | None = None, contact_id: int | None = None,
            user_id: int | None = None, sent_by: int | None = None, building_id: int | None = None) -> Notification:
    """Send one message and record it in the outbox."""
    if channel == "sms":
        st, provider, err = send_sms(to, message)
    else:
        st, provider, err = send_email(to, subject, message)
    n = Notification(channel=channel, to=to, recipient=recipient, message=message, status=st, provider=provider,
                     error=err, alert_id=alert_id, contact_id=contact_id, user_id=user_id, sent_by=sent_by,
                     building_id=building_id)
    db.add(n)
    db.flush()  # gives the Notification its id; the caller commits
    return n


# ---- message text -----------------------------------------------------------

def app_url() -> str:
    """Base address of the web app, used for links in messages (APP_URL, no trailing slash)."""
    return os.getenv("APP_URL", "http://localhost:8000").rstrip("/")


def alert_text(a: Alert, for_contact: bool = False, lang: str | None = "en") -> str:
    """Short enough for one or two SMS: what, where, cost, link. Written in `lang` (see messages.py)."""
    unit = a.meter.unit
    where = f"{unit.floor.building.name}, {unit.floor.name}, {unit.name}"
    impact = alert_impact(a.kind, a.meter.kind, a.value, a.expected) or {}
    kind, severity = M.text(lang, f"kind_{a.kind}"), M.text(lang, f"sev_{a.severity}")
    cost = ""
    if impact.get("cost_inr_month"):  # add the cost only when the waste can be priced
        cost = M.text(lang, "cost", waste=f"{impact['waste']:,.0f}", unit=impact["unit"],
                      period=M.text(lang, f"per_{impact['period']}"), cost=f"{impact['cost_inr_month']:,.0f}")
    head = M.text(lang, "head", kind=kind, severity=severity, where=where)
    if for_contact:  # service staff get the meter serial instead of an app link
        return head + cost + M.text(lang, "contact", serial=a.meter.serial)
    return f"{head}{cost} {app_url()}/alerts?focus={a.id}"


def alert_subject(a: Alert, lang: str | None = "en") -> str:
    """Email subject line for an alert, in `lang`."""
    return M.text(lang, "subject", kind=M.text(lang, f"kind_{a.kind}"), severity=M.text(lang, f"sev_{a.severity}"))


# ---- who to tell automatically --------------------------------------------------

def recipients_for(db: Session, building_id: int) -> list[User]:
    """Staff who should hear about alerts in a building: all admins plus that building's warden.
    Only users who switched on SMS or email are returned.
    """
    return list(db.scalars(select(User).where(
        # admins hear about every building, a manager (warden) only about their own
        or_(User.role == "admin", (User.role == "manager") & (User.building_id == building_id)),
        or_(User.notify_sms.is_(True), User.notify_email.is_(True)),  # at least one channel switched on
    )))


def notify_alert(db: Session, alert: Alert) -> list[Notification]:
    """Send one alert by SMS and/or email to every staff member who should get it.
    Returns the Notification rows created; the caller commits them.
    """
    building_id = alert.meter.unit.floor.building_id
    out = []
    for u in recipients_for(db, building_id):
        # skip users who only want more serious alerts (if not set: high and above)
        if SEVERITY_RANK[alert.severity] < SEVERITY_RANK.get(u.notify_min_severity, 2):
            continue
        text = alert_text(alert, lang=u.language)  # in the language this person uses the app in
        common = dict(recipient=f"{u.name} ({'warden' if u.role == 'manager' else u.role})", alert_id=alert.id,
                      user_id=u.id, building_id=building_id)
        if u.notify_sms and u.phone:  # SMS only if they gave a phone number
            out.append(deliver(db, "sms", u.phone, text, **common))
        if u.notify_email:
            out.append(deliver(db, "email", u.email, text, subject=alert_subject(alert, u.language), **common))
    return out


def suggested_contacts(db: Session, alert: Alert) -> list[Contact]:
    """Staff for this alert: the right trade first (plumber for water, electrician for power), same hostel first."""
    building_id = alert.meter.unit.floor.building_id
    trade = TRADE_FOR[alert.meter.kind]
    rows = db.scalars(select(Contact).where(or_(Contact.building_id == building_id, Contact.building_id.is_(None)))).all()
    # False sorts before True, so each test pushes worse matches down the list: right trade first,
    # then caretakers, then available people, then the same hostel, then by name
    return sorted(rows, key=lambda c: (c.trade != trade, c.trade != "caretaker", not c.available,
                                       c.building_id is None, c.name))


# ---- hook: new alerts trigger notifications ------------------------------------------
# How it works: before_flush remembers new Alert objects, after_flush collects their ids,
# after_commit sends the notifications and after_rollback forgets them.

def _after_commit(session: Session) -> None:
    """SQLAlchemy calls this after every commit. Sends notifications for alerts saved in it.
    Waiting for the commit means nobody is told about an alert that was rolled back.
    """
    ids = session.info.pop("sw_new_alerts", None)  # take the ids and clear them, so each is sent once
    if not ids:
        return
    run = lambda: _notify_ids(ids)  # noqa: E731
    # Demo/offline delivery is instant, so do it inline (keeps tests deterministic);
    # real providers make network calls, so don't make the reading request wait for them.
    if sms_provider() == "demo" and not email_live():
        run()
    else:
        threading.Thread(target=run, daemon=True).start()


def _notify_ids(ids: list[int]) -> None:
    """Load the alerts by id in a new database session and notify staff about the serious,
    recent ones. A new session is needed because this may run in a background thread.
    """
    with SessionLocal() as db:
        cutoff = datetime.now() - AUTO_MAX_AGE  # older alerts (e.g. seeded history) are not sent
        for alert in db.scalars(select(Alert).where(Alert.id.in_(ids))):
            if SEVERITY_RANK[alert.severity] >= SEVERITY_RANK[AUTO_MIN_SEVERITY] and alert.ts >= cutoff:
                notify_alert(db, alert)
        db.commit()  # saves the outbox rows; this commit has no new alerts, so it sends nothing more


def _ids_after_flush(session: Session, _ctx) -> None:
    """SQLAlchemy calls this after every flush. The remembered alerts now have ids,
    so their ids are kept until the transaction commits.
    """
    # session.new is empty after flush, so ids are captured in before_flush and resolved here.
    pending = session.info.pop("sw_pending", [])
    if pending:
        session.info.setdefault("sw_new_alerts", []).extend(a.id for a in pending if a.id)


def _before_flush(session: Session, _ctx, _instances) -> None:
    """SQLAlchemy calls this before every flush. Remembers the new Alert objects being saved.
    Their ids do not exist yet, so the objects are kept in session.info for now.
    """
    alerts = [o for o in session.new if isinstance(o, Alert)]
    if alerts:
        session.info.setdefault("sw_pending", []).extend(alerts)


def install() -> None:
    """Called once at start-up (main.py)."""
    # only once, so calling install() twice does not send every message twice
    if not event.contains(Session, "before_flush", _before_flush):
        # listening on the Session class gives these hooks to every database session in the app
        event.listen(Session, "before_flush", _before_flush)
        event.listen(Session, "after_flush", _ids_after_flush)
        event.listen(Session, "after_commit", _after_commit)
        event.listen(Session, "after_rollback", _forget)


def _forget(session: Session) -> None:
    """SQLAlchemy calls this after a rollback. Drops the remembered alerts, as they were never saved."""
    session.info.pop("sw_pending", None)
    session.info.pop("sw_new_alerts", None)
