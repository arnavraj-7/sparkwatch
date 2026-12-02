"""Request dependencies: the current user, role checks and data-scope checks."""
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_db
from .models import Building, Floor, Meter, Unit, User
from .security import decode_token

# Reads the "Authorization: Bearer <token>" header. auto_error=False lets us send our own 401 message.
_bearer = HTTPBearer(auto_error=False)


def user_from_token(db: Session, token: str | None) -> User | None:
    """Find the user a login token belongs to. Returns None if the token is missing, invalid or expired."""
    if not token:
        return None
    payload = decode_token(token)
    if not payload:
        return None
    return db.get(User, int(payload["sub"]))  # "sub" holds the user id, set in security.create_token


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)
) -> User:
    """FastAPI dependency: the signed-in user for this request, or a 401 error if not signed in."""
    user = user_from_token(db, creds.credentials if creds else None)
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in or session expired")
    return user


def require_role(*roles: str):
    """Build a dependency that only lets users with one of these roles through (403 for anyone else)."""
    def checker(user: User = Depends(current_user)) -> User:
        """Return the signed-in user if their role is allowed, otherwise refuse the request."""
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role cannot do this")
        return user
    return checker


admin_only = require_role("admin")  # used on routes only the campus admin may call
staff_only = require_role("admin", "manager")  # admins and hostel managers (wardens), not residents


# ---- data scope -----------------------------------------------------------
# Residents see only their unit; managers see only their building; admins see everything.

def building_of(db: Session, scope: str, scope_id: int | None) -> int | None:
    """Return the building id that a scope belongs to (None for the whole campus)."""
    if scope == "campus":
        return None
    if scope == "building":
        return scope_id
    if scope == "floor":
        floor = db.get(Floor, scope_id)
        return floor.building_id if floor else None
    if scope == "unit":
        unit = db.get(Unit, scope_id)
        return unit.floor.building_id if unit else None
    if scope == "meter":
        meter = db.get(Meter, scope_id)
        return meter.unit.floor.building_id if meter else None
    raise HTTPException(400, f"Unknown scope '{scope}'")


def check_scope(db: Session, user: User, scope: str, scope_id: int | None) -> None:
    """Stop the request with a 403 error if this user may not see data for the given scope.
    Returns nothing when access is allowed.
    """
    if user.role == "admin":
        return
    if user.role == "resident":
        if scope == "unit" and scope_id == user.unit_id:
            return
        if scope == "meter":
            meter = db.get(Meter, scope_id)
            if meter and meter.unit_id == user.unit_id:
                return
        raise HTTPException(403, "Residents can only view their own unit")
    # manager
    # campus-wide (building None) or another hostel's data is refused
    if user.building_id is None or building_of(db, scope, scope_id) != user.building_id:
        raise HTTPException(403, "Managers can only view their own building")


def default_scope(user: User) -> tuple[str, int | None]:
    """The scope a user sees when they do not pick one: their unit, their building, or the whole campus."""
    if user.role == "resident" and user.unit_id:
        return "unit", user.unit_id
    if user.role == "manager" and user.building_id:
        return "building", user.building_id
    return "campus", None


def meters_in_scope(db: Session, scope: str, scope_id: int | None, kind: str | None = None) -> list[Meter]:
    """All meters inside a scope, optionally only one kind (electricity or water).
    Does not check permissions; call check_scope first.
    """
    # join up the hierarchy so we can filter meters by their unit, floor or building
    q = select(Meter).join(Unit).join(Floor).join(Building)
    if scope == "building":
        q = q.where(Building.id == scope_id)
    elif scope == "floor":
        q = q.where(Floor.id == scope_id)
    elif scope == "unit":
        q = q.where(Unit.id == scope_id)
    elif scope == "meter":
        q = q.where(Meter.id == scope_id)
    if kind:
        q = q.where(Meter.kind == kind)
    return list(db.scalars(q))
