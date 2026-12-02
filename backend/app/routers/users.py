"""Admin user management."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import admin_only
from ..models import Building, Unit, User
from ..schemas import UserCreate, UserOut, UserUpdate
from ..security import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


def _validate_links(db: Session, role: str, building_id: int | None, unit_id: int | None) -> None:
    """Check that a user's building and unit exist and fit the role.
    A manager (warden) needs a building and a resident needs a unit. Raises 400 if not.
    """
    if building_id is not None and not db.get(Building, building_id):
        raise HTTPException(400, "Building not found")
    if unit_id is not None and not db.get(Unit, unit_id):
        raise HTTPException(400, "Unit not found")
    if role == "manager" and building_id is None:
        raise HTTPException(400, "A manager must be assigned a building")
    if role == "resident" and unit_id is None:
        raise HTTPException(400, "A resident must be assigned a unit")


@router.get("", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Returns every user, sorted by role and then name."""
    return list(db.scalars(select(User).order_by(User.role, User.name)))


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, db: Session = Depends(get_db), _=Depends(admin_only)):
    """Admin only. Creates a user with a hashed password and returns it.
    Returns 409 if the email is already taken.
    """
    if db.scalar(select(User).where(User.email == body.email)):
        raise HTTPException(409, "A user with this email already exists")
    _validate_links(db, body.role, body.building_id, body.unit_id)
    building_id = body.building_id
    if body.role == "resident" and body.unit_id:
        building_id = db.get(Unit, body.unit_id).floor.building_id  # a resident's building comes from their unit
    user = User(name=body.name, email=body.email, password_hash=hash_password(body.password),
                role=body.role, building_id=building_id, unit_id=body.unit_id)
    db.add(user)
    db.commit()
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, db: Session = Depends(get_db), admin=Depends(admin_only)):
    """Admin only. Changes only the fields that were sent; a new password is hashed first.
    An admin cannot remove their own admin role, so they cannot lock themselves out.
    """
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    data = body.model_dump(exclude_unset=True)  # only the fields the client actually sent
    if "password" in data:
        user.password_hash = hash_password(data.pop("password"))
    for k, v in data.items():
        setattr(user, k, v)
    # checked after the changes are applied; raising here means nothing is committed
    if user.id == admin.id and user.role != "admin":
        raise HTTPException(400, "You cannot remove your own admin role")
    _validate_links(db, user.role, user.building_id, user.unit_id)
    db.commit()
    return user


@router.delete("/{user_id}", status_code=204)
def delete_user(user_id: int, db: Session = Depends(get_db), admin=Depends(admin_only)):
    """Admin only. Deletes a user. An admin cannot delete their own account."""
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    if user.id == admin.id:
        raise HTTPException(400, "You cannot delete yourself")
    db.delete(user)
    db.commit()
