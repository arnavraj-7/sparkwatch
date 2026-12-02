"""Password hashing (PBKDF2, standard library) and JWT tokens."""
import base64
import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

import jwt

from .config import JWT_ALGORITHM, JWT_EXPIRE_HOURS, JWT_SECRET

_ITERATIONS = 200_000  # hashing rounds; more rounds make guessing passwords slower for an attacker


def hash_password(password: str) -> str:
    """Turn a plain password into a salted PBKDF2 hash that is safe to store.
    Returns "pbkdf2$<iterations>$<salt>$<hash>"; the plain password is never saved.
    """
    salt = os.urandom(16)  # random per password, so two equal passwords get different hashes
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ITERATIONS)
    return "pbkdf2${}${}${}".format(
        _ITERATIONS, base64.b64encode(salt).decode(), base64.b64encode(digest).decode()
    )


def verify_password(password: str, stored: str) -> bool:
    """Check a typed password against a stored hash by hashing it again with the same salt.
    Returns False for a wrong password or a badly formed stored value.
    """
    try:
        _, iterations, salt_b64, digest_b64 = stored.split("$")
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
    except ValueError:
        return False
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(iterations))
    return hmac.compare_digest(digest, expected)  # constant-time compare, so timing does not leak how much matched


def create_token(user_id: int, role: str) -> str:
    """Make a signed JWT login token holding the user's id and role, valid for JWT_EXPIRE_HOURS."""
    now = datetime.now(timezone.utc)
    # sub = user id, iat = issued at, exp = expiry time (the jwt library rejects the token after it)
    payload = {"sub": str(user_id), "role": role, "iat": now, "exp": now + timedelta(hours=JWT_EXPIRE_HOURS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_token(token: str) -> dict | None:
    """Check a token's signature and expiry. Returns its payload, or None if it is forged, broken or expired."""
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None
