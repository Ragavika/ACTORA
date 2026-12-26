from collections.abc import Generator

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from ..core.config import settings
from .base import Base

engine = create_engine(settings.database_url, pool_pre_ping=True) if settings.database_url else None
SessionLocal = (
    sessionmaker(autocommit=False, autoflush=False, expire_on_commit=False, bind=engine)
    if engine
    else None
)


def get_db() -> Generator[Session, None, None]:
    if SessionLocal is None:
        raise HTTPException(
            status_code=503,
            detail="PostgreSQL is not configured. Set DATABASE_URL in backend/.env and restart the backend.",
        )
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
