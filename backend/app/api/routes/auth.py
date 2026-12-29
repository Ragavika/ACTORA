import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import SESSION_COOKIE_NAME, get_current_user
from app.core.config import settings
from app.core.security import create_session_token, hash_password, hash_session_token, verify_password
from app.db.database import get_db
from app.models import AuthSession, ChatMessage, Task, User

router = APIRouter(prefix="/auth", tags=["authentication"])
SESSION_DURATION = timedelta(days=7)
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str


def _set_session_cookie(response: Response, token: str) -> None:
    secure_cookie = _secure_cookie()
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=int(SESSION_DURATION.total_seconds()),
        httponly=True,
        secure=secure_cookie,
        samesite="none" if secure_cookie else "lax",
        path="/api",
    )


def _secure_cookie() -> bool:
    return (
        settings.vercel_env.lower() in {"production", "preview"}
        or settings.app_env.lower() not in {"development", "dev", "test", "local"}
    )


@router.post("/register")
def register(
    payload: Credentials,
    response: Response,
    db: Session = Depends(get_db),
):
    existing_user_id = db.scalar(
        select(User.id).where(func.lower(User.email) == payload.email).limit(1)
    )
    if existing_user_id is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    is_first_user = db.scalar(select(func.count()).select_from(User)) == 0
    user = User(email=payload.email, password_hash=hash_password(payload.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from error

    if is_first_user:
        db.execute(update(Task).where(Task.user_id.is_(None)).values(user_id=user.id))
        db.execute(update(ChatMessage).where(ChatMessage.user_id.is_(None)).values(user_id=user.id))

    token = create_session_token()
    db.add(AuthSession(
        token_hash=hash_session_token(token),
        user_id=user.id,
        expires_at=datetime.now(timezone.utc) + SESSION_DURATION,
    ))
    db.commit()
    _set_session_cookie(response, token)
    return {
        "status": "success",
        "data": UserResponse.model_validate(user),
        "claimed_legacy_data": is_first_user,
    }


@router.post("/login")
def login(
    payload: Credentials,
    response: Response,
    db: Session = Depends(get_db),
):
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    now = datetime.now(timezone.utc)
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    token = create_session_token()
    db.add(AuthSession(
        token_hash=hash_session_token(token),
        user_id=user.id,
        expires_at=now + SESSION_DURATION,
    ))
    db.commit()
    _set_session_cookie(response, token)
    return {"status": "success", "data": UserResponse.model_validate(user)}


@router.get("/me")
def current_user(user: User = Depends(get_current_user)):
    return {"status": "success", "data": UserResponse.model_validate(user)}


@router.post("/logout")
def logout(
    response: Response,
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    secure_cookie = _secure_cookie()
    if session_token:
        auth_session = db.get(AuthSession, hash_session_token(session_token))
        if auth_session is not None:
            db.delete(auth_session)
            db.commit()
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/api",
        httponly=True,
        secure=secure_cookie,
        samesite="none" if secure_cookie else "lax",
    )
    return {"status": "success", "message": "Signed out"}
