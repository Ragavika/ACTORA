from datetime import datetime, timezone

from fastapi import Cookie, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_session_token
from app.db.database import get_db
from app.models import AuthSession, User

SESSION_COOKIE_NAME = "actora_session"


def get_current_user(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    db: Session = Depends(get_db),
) -> User:
    if not session_token:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")

    auth_session = db.get(AuthSession, hash_session_token(session_token))
    if auth_session is None:
        raise HTTPException(status_code=401, detail="Your session is invalid. Please sign in again.")

    now = datetime.now(timezone.utc)
    expires_at = auth_session.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        db.delete(auth_session)
        db.commit()
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.")

    user = db.get(User, auth_session.user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Your session is invalid. Please sign in again.")
    return user
