from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from apscheduler.schedulers.background import BackgroundScheduler
from app.api.routes.auth import router as auth_router
from app.api.routes.ai import router as ai_router
from app.api.routes.voice import router as voice_router
from app.api.routes.index import router as api_router
from app.api.routes.tasks import router as tasks_router
from app.core.config import settings
from app.db.database import Base, SessionLocal, engine
from app.db.migrations import ensure_task_assistant_columns, ensure_user_ownership_columns
from app.models import AuthSession, ChatMessage, Task, User
from app.scheduler.recurring import materialize_due_occurrences

app = FastAPI(
    title=settings.app_name,
    openapi_url="/openapi.json"
)
scheduler = BackgroundScheduler(timezone="UTC")

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://actora.vercel.app",
]
if settings.frontend_url not in allowed_origins:
    allowed_origins.append(settings.frontend_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix="/api")
app.include_router(auth_router, prefix="/api")
app.include_router(ai_router, prefix="/api")
app.include_router(voice_router, prefix="/api")
app.include_router(tasks_router, prefix="/api")


@app.on_event("startup")
def create_database_tables():
    if engine is not None:
        Base.metadata.create_all(bind=engine)
        ensure_user_ownership_columns(engine)
        ensure_task_assistant_columns(engine)
        scheduler.add_job(
            _materialize_due_occurrences,
            trigger="interval",
            seconds=30,
            id="materialize_recurring_tasks",
            replace_existing=True,
            coalesce=True,
            max_instances=1,
        )
        scheduler.start()


def _materialize_due_occurrences():
    if SessionLocal is None:
        return
    with SessionLocal() as db:
        materialize_due_occurrences(db)


@app.on_event("shutdown")
def stop_scheduler():
    if scheduler.running:
        scheduler.shutdown(wait=True)


@app.get("/")
async def root():
    return {"message": "ACTORA backend"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
