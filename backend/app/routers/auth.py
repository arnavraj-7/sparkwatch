"""Sign-in: check an email and password and hand out a login token."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import current_user
from ..models import User
from ..schemas import LoginIn, TokenOut, UserOut
from ..security import create_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)):
    """Anyone may call this. Checks the email and password and returns a token plus the user.
    The frontend sends the token in the Authorization header on every later request.
    """
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))  # emails are saved lower-case
    if not user or not verify_password(body.password, user.password_hash):  # same reply for both cases
        raise HTTPException(401, "Wrong email or password")
    return {"token": create_token(user.id, user.role), "user": user}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    """Any signed-in user. Returns the user the token belongs to (used when the app loads)."""
    return user
