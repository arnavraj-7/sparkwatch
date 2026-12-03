"""Service contacts (plumbers, electricians...), notification settings, sending and the outbox."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import current_user, staff_only
from ..models import CHANNELS, CONTACT_TRADES, SEVERITIES, Alert, Building, Contact, Notification, User
from ..services import messages, notify
from ..services.realtime import hub
from ..services.serialize import alert_dict

router = APIRouter(prefix="/api", tags=["notifications"])


class ContactIn(BaseModel):
    """Request body for adding a service contact (plumber, electrician and so on)."""
    name: str = Field(min_length=2, max_length=120)
    trade: str
    phone: str = Field(min_length=6, max_length=20)
    email: str | None = None
    building_id: int | None = None
    shift: str = ""
    notes: str = ""
    available: bool = True


class ContactPatch(BaseModel):
    """Request body for editing a contact. Only the fields that are sent are changed."""
    name: str | None = Field(None, min_length=2, max_length=120)
    trade: str | None = None
    phone: str | None = Field(None, min_length=6, max_length=20)
    email: str | None = None
    building_id: int | None = None
    shift: str | None = None
    notes: str | None = None
    available: bool | None = None


class MessageIn(BaseModel):
    """Request body for messaging a contact: channel (sms or email), text and an optional alert."""
    channel: str = "sms"
    message: str = Field(min_length=1, max_length=800)
    alert_id: int | None = None


class NotifySettings(BaseModel):
    """Request body for a staff member's own alert settings."""
    phone: str | None = Field(None, max_length=20)
    notify_sms: bool | None = None
    notify_email: bool | None = None
    notify_min_severity: str | None = None


def contact_dict(c: Contact) -> dict:
    """Turn a Contact row into JSON. A contact with no building serves the whole campus."""
    return {"id": c.id, "name": c.name, "trade": c.trade, "phone": c.phone, "email": c.email,
            "building_id": c.building_id, "building_name": c.building.name if c.building else "Whole campus",
            "shift": c.shift, "notes": c.notes, "available": c.available}


def notification_dict(n: Notification) -> dict:
    """Turn a Notification (outbox) row into JSON.
    `automatic` is True when the system sent it rather than a person.
    """
    return {"id": n.id, "channel": n.channel, "to": n.to, "recipient": n.recipient, "message": n.message,
            "status": n.status, "provider": n.provider, "error": n.error, "alert_id": n.alert_id,
            "contact_id": n.contact_id, "automatic": n.sent_by is None, "sent_by": n.sent_by,
            "created_at": n.created_at.isoformat()}


def settings_dict(u: User) -> dict:
    """The user's alert settings plus which SMS and email providers are live."""
    return {"phone": u.phone or "", "notify_sms": u.notify_sms, "notify_email": u.notify_email,
            "notify_min_severity": u.notify_min_severity, "email": u.email, **notify.status()}


def _can_edit(user: User, building_id: int | None) -> bool:
    """True if the user may change a contact of this building. Campus-wide contacts are admin only."""
    return user.role == "admin" or (building_id is not None and building_id == user.building_id)


def _get_contact(db: Session, user: User, contact_id: int) -> Contact:
    """Fetch a contact or raise 404. Wardens may only open their own hostel's contacts
    and the campus-wide ones (403 otherwise).
    """
    c = db.get(Contact, contact_id)
    if not c:
        raise HTTPException(404, "Contact not found")
    if user.role == "manager" and c.building_id not in (None, user.building_id):
        raise HTTPException(403, "This contact belongs to another hostel")
    return c


def _check(body, user: User, db: Session) -> None:
    """Check the trade and building in a contact body. Raises 422 or 404 if either is wrong."""
    if body.trade is not None and body.trade not in CONTACT_TRADES:
        raise HTTPException(422, f"trade must be one of {', '.join(CONTACT_TRADES)}")
    if body.building_id is not None and not db.get(Building, body.building_id):
        raise HTTPException(404, "Building not found")


# ---- my settings -----------------------------------------------------------------

@router.get("/me/notify")
def my_settings(user: User = Depends(staff_only)):
    """Staff only. Returns the caller's own alert settings."""
    return settings_dict(user)


@router.patch("/me/notify")
def update_my_settings(body: NotifySettings, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Changes the caller's own alert settings and returns them.
    SMS cannot be switched on without a phone number.
    """
    if body.notify_min_severity is not None and body.notify_min_severity not in SEVERITIES:
        raise HTTPException(422, f"notify_min_severity must be one of {', '.join(SEVERITIES)}")
    data = body.model_dump(exclude_unset=True)
    # use the new phone number if one was sent, otherwise the saved one
    if data.get("notify_sms") and not (data.get("phone", user.phone) or "").strip():
        raise HTTPException(422, "Add a phone number to get SMS alerts")
    me = db.get(User, user.id)  # load the user in this session, then change and save it
    for k, v in data.items():
        setattr(me, k, v.strip() if isinstance(v, str) else v)  # trim spaces from text values
    db.commit()
    return settings_dict(me)


class LanguageIn(BaseModel):
    language: str


@router.patch("/me/language")
def set_language(body: LanguageIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Any signed-in user. Saves the language picked in the app, so SMS and email alerts use it too."""
    if body.language not in messages.LANGUAGES:
        raise HTTPException(422, f"language must be one of {', '.join(messages.LANGUAGES)}")
    me = db.get(User, user.id)
    me.language = body.language
    db.commit()
    return {"language": me.language}


@router.post("/me/notify/test")
def send_test(channel: str = Query("sms"), db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Sends a test SMS or email to the caller and returns the outbox entry."""
    if channel not in CHANNELS:
        raise HTTPException(422, "channel must be sms or email")
    to = user.phone if channel == "sms" else user.email
    if not to:
        raise HTTPException(422, "Add a phone number first")
    n = notify.deliver(db, channel, to, messages.text(user.language, "test", name=user.name),
                       subject="Spark Watch test", recipient=user.name, user_id=user.id, sent_by=user.id,
                       building_id=user.building_id)
    db.commit()
    return notification_dict(n)


# ---- contacts --------------------------------------------------------------------

@router.get("/contacts")
def list_contacts(trade: str | None = None, building_id: int | None = None, q: str | None = None,
                  db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Wardens see their own hostel's contacts and the campus-wide ones.
    Returns contacts sorted by trade and name, with optional filters.
    """
    query = select(Contact).order_by(Contact.trade, Contact.name)
    if user.role == "manager":
        query = query.where(or_(Contact.building_id == user.building_id, Contact.building_id.is_(None)))
    if trade:
        query = query.where(Contact.trade == trade)
    if building_id:
        query = query.where(Contact.building_id == building_id)
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Contact.name.ilike(like), Contact.phone.ilike(like), Contact.notes.ilike(like)))
    return [contact_dict(c) for c in db.scalars(query)]


@router.post("/contacts", status_code=201)
def create_contact(body: ContactIn, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Adds a contact and returns it.
    A contact added by a warden always belongs to the warden's own hostel.
    """
    _check(body, user, db)
    if user.role == "manager":
        if body.building_id not in (None, user.building_id):
            raise HTTPException(403, "Wardens can only add contacts for their own hostel")
        body.building_id = user.building_id
    c = Contact(**body.model_dump())
    db.add(c)
    db.commit()
    return contact_dict(c)


@router.patch("/contacts/{contact_id}")
def update_contact(contact_id: int, body: ContactPatch, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Changes the fields that were sent and returns the contact.
    Wardens may only edit their own hostel's contacts and cannot move them to another hostel.
    """
    c = _get_contact(db, user, contact_id)
    if not _can_edit(user, c.building_id):
        raise HTTPException(403, "Only an admin can edit campus-wide contacts")
    _check(body, user, db)
    data = body.model_dump(exclude_unset=True)
    if user.role == "manager" and "building_id" in data and data["building_id"] != user.building_id:
        raise HTTPException(403, "Wardens can only keep contacts in their own hostel")
    for k, v in data.items():
        setattr(c, k, v)
    db.commit()
    return contact_dict(c)


@router.delete("/contacts/{contact_id}", status_code=204)
def delete_contact(contact_id: int, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Deletes a contact. Wardens may only delete their own hostel's contacts."""
    c = _get_contact(db, user, contact_id)
    if not _can_edit(user, c.building_id):
        raise HTTPException(403, "Only an admin can delete campus-wide contacts")
    db.delete(c)
    db.commit()


@router.post("/contacts/{contact_id}/message")
def message_contact(contact_id: int, body: MessageIn, db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Send a contact an SMS or email, optionally about an alert (which is then marked acknowledged)."""
    c = _get_contact(db, user, contact_id)
    if body.channel not in CHANNELS:
        raise HTTPException(422, "channel must be sms or email")
    if body.channel == "email" and not c.email:
        raise HTTPException(422, f"{c.name} has no email address")
    alert = None
    if body.alert_id is not None:
        alert = db.get(Alert, body.alert_id)
        if not alert:
            raise HTTPException(404, "Alert not found")
        if user.role == "manager" and alert.meter.unit.floor.building_id != user.building_id:
            raise HTTPException(403, "This alert is not in your building")
    n = notify.deliver(db, body.channel, c.phone if body.channel == "sms" else c.email, body.message,
                       subject="Spark Watch: please check", recipient=f"{c.name} ({c.trade})", alert_id=body.alert_id,
                       contact_id=c.id, sent_by=user.id,
                       building_id=alert.meter.unit.floor.building_id if alert else c.building_id)
    if alert and n.status != "failed":  # note it on the alert only if it did not fail
        line = f"{c.name} ({c.trade}) sent an {body.channel.upper()} by {user.name}."
        alert.note = f"{alert.note}\n{line}".strip() if alert.note else line  # add a line to the note
        if alert.status == "open":
            alert.status = "acknowledged"
        alert.updated_by = user.id
    db.commit()
    if alert:
        hub.publish({"type": "alert", "alert": alert_dict(alert), "update": True})  # update live dashboards
    return notification_dict(n)


@router.get("/alerts/{alert_id}/contacts")
def contacts_for_alert(alert_id: int, lang: str | None = Query(None), db: Session = Depends(get_db),
                       user: User = Depends(staff_only)):
    """Who to send this alert to (right trade, same hostel first) and a ready-to-send message,
    written in `lang` (default: the caller's language; staff can switch it before sending)."""
    alert = db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    if user.role == "manager" and alert.meter.unit.floor.building_id != user.building_id:
        raise HTTPException(403, "This alert is not in your building")
    return {"trade": notify.TRADE_FOR[alert.meter.kind],
            "message": notify.alert_text(alert, for_contact=True, lang=lang or user.language),
            "contacts": [contact_dict(c) for c in notify.suggested_contacts(db, alert)]}


# ---- outbox ----------------------------------------------------------------------

@router.get("/notifications")
def list_notifications(alert_id: int | None = None, channel: str | None = None, limit: int = Query(100, le=500),
                       db: Session = Depends(get_db), user: User = Depends(staff_only)):
    """Staff only. Returns the outbox (sent messages), newest first,
    optionally only for one alert or one channel.
    """
    q = select(Notification).order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit)
    if user.role == "manager":
        # A warden sees messages about their hostel, except ones addressed to other staff (e.g. the admin's phone).
        q = q.where(or_(and_(Notification.building_id == user.building_id,
                             or_(Notification.user_id.is_(None), Notification.user_id == user.id)),
                        Notification.sent_by == user.id, Notification.user_id == user.id))
    if alert_id:
        q = q.where(Notification.alert_id == alert_id)
    if channel:
        q = q.where(Notification.channel == channel)
    return [notification_dict(n) for n in db.scalars(q)]


@router.get("/notify/status")
def provider_status(_: User = Depends(staff_only)):
    """Staff only. Returns which SMS and email providers are set up and whether they really send."""
    return notify.status()
