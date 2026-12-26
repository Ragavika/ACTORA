from fastapi import APIRouter
from fastapi.responses import JSONResponse

router = APIRouter()

@router.get("/health")
async def health():
    return {"status": "success", "message": "ACTORA backend is running"}

@router.get("/health/db")
async def health_db():
    from app.db.database import engine
    if engine is None:
        return {"status": "error", "message": "PostgreSQL is not configured"}
    try:
        from sqlalchemy import text
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "success", "message": "PostgreSQL is available"}
    except Exception as e:
        return {"status": "error", "message": f"PostgreSQL unavailable: {str(e)}"}
