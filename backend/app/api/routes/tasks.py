from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models import Task

router = APIRouter(prefix="/tasks", tags=["tasks"])


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    priority: Literal["High", "Medium", "Low"] = "Medium"
    due: str = Field(default="Today", max_length=80)
    state: Literal["pending", "in_progress", "done"] = "pending"


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    priority: Literal["High", "Medium", "Low"] | None = None
    due: str | None = Field(default=None, max_length=80)
    state: Literal["pending", "in_progress", "done"] | None = None


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    priority: str
    due: str
    state: str


@router.get("")
async def list_tasks(db: Session = Depends(get_db)):
    tasks = db.scalars(select(Task).order_by(Task.created_at, Task.id)).all()
    return {"status": "success", "data": tasks}


@router.post("", response_model=dict)
async def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    task = Task(**payload.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return {"status": "success", "data": TaskResponse.model_validate(task)}


@router.patch("/{task_id}")
async def update_task(task_id: str, payload: TaskUpdate, db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(task, key, value)
    db.commit()
    db.refresh(task)
    return {"status": "success", "data": TaskResponse.model_validate(task)}


@router.delete("/{task_id}")
async def delete_task(task_id: str, db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    deleted = TaskResponse.model_validate(task)
    db.delete(task)
    db.commit()
    return {"status": "success", "data": deleted}
