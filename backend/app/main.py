from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.api.routes.ai import router as ai_router
from app.api.routes.voice import router as voice_router
from app.api.routes.index import router as api_router
from app.api.routes.tasks import router as tasks_router
from app.core.config import settings
from app.db.database import Base, engine
from app.models import ChatMessage, Task

app = FastAPI(
    title=settings.app_name,
    openapi_url="/openapi.json"
)

allowed_origins = ["http://localhost:5173"]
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
app.include_router(ai_router, prefix="/api")
app.include_router(voice_router, prefix="/api")
app.include_router(tasks_router, prefix="/api")


@app.on_event("startup")
def create_database_tables():
    if engine is not None:
        Base.metadata.create_all(bind=engine)


@app.get("/")
async def root():
    return {"message": "ACTORA backend"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
