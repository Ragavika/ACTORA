from datetime import datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.database import get_db
from app.models import ChatConversation, ChatMessage, RecurringSchedule, Task, User
from app.services.chat_history import list_conversation_messages
from app.services.task_scheduling import create_recurring_task as build_recurring_task

router = APIRouter(prefix="/tasks", tags=["tasks"])


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    description: str = Field(default="", max_length=4000)
    priority: Literal["High", "Medium", "Low"] = "Medium"
    due: str = Field(default="Today", max_length=80)
    due_at: datetime | None = None
    state: Literal["pending", "in_progress", "done"] = "pending"

    @field_validator("due_at")
    @classmethod
    def require_timezone_for_deadline(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Deadline must include a timezone.")
        return value.astimezone(timezone.utc) if value is not None else None

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str) -> str:
        return value.strip()


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    description: str | None = Field(default=None, max_length=4000)
    priority: Literal["High", "Medium", "Low"] | None = None
    due: str | None = Field(default=None, max_length=80)
    due_at: datetime | None = None
    state: Literal["pending", "in_progress", "done"] | None = None

    @field_validator("due_at")
    @classmethod
    def require_timezone_for_deadline(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Deadline must include a timezone.")
        return value.astimezone(timezone.utc) if value is not None else None

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class RecurringTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    description: str = Field(default="", max_length=4000)
    priority: Literal["High", "Medium", "Low"] = "Medium"
    due_at: datetime
    timezone: str = Field(min_length=1, max_length=64)
    frequency: Literal["daily", "weekdays", "weekly", "monthly"]
    weekdays: list[int] = Field(default_factory=list, max_length=7)

    @field_validator("due_at")
    @classmethod
    def require_timezone_for_first_deadline(cls, value: datetime) -> datetime:
        if value.utcoffset() is None:
            raise ValueError("Deadline must include a timezone.")
        return value.astimezone(timezone.utc)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as error:
            raise ValueError("Choose a valid timezone.") from error
        return value

    @field_validator("weekdays")
    @classmethod
    def validate_weekdays(cls, value: list[int]) -> list[int]:
        if any(day < 0 or day > 6 for day in value) or len(set(value)) != len(value):
            raise ValueError("Weekdays must be unique values from 0 to 6.")
        return sorted(value)

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str) -> str:
        return value.strip()


class TaskResponse(BaseModel):
    id: str
    title: str
    description: str = ""
    priority: str
    due: str
    due_at: datetime | None = None
    state: str
    recurrence_id: str | None = None
    recurrence_frequency: str | None = None
    recurrence_active: bool | None = None


class RecurringScheduleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    frequency: str
    weekdays: str
    timezone: str
    next_occurrence_at: datetime
    active: bool

    @field_validator("next_occurrence_at", mode="before")
    @classmethod
    def normalize_next_occurrence_timezone(cls, value: datetime | str) -> datetime | str:
        if isinstance(value, datetime) and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


def serialize_task(task: Task, schedule: RecurringSchedule | None = None) -> TaskResponse:
    due_at = task.due_at
    if due_at is not None and due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=timezone.utc)
    return TaskResponse(
        id=task.id,
        title=task.title,
        description=task.description,
        priority=task.priority,
        due=task.due,
        due_at=due_at,
        state=task.state,
        recurrence_id=task.recurrence_id,
        recurrence_frequency=schedule.frequency if schedule else None,
        recurrence_active=schedule.active if schedule else None,
    )


@router.get("")
async def list_tasks(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows = db.execute(
        select(Task, RecurringSchedule)
        .outerjoin(RecurringSchedule, Task.recurrence_id == RecurringSchedule.id)
        .where(Task.user_id == user.id)
        .order_by(Task.due_at.is_(None), Task.due_at, Task.created_at, Task.id)
    ).all()
    return {
        "status": "success",
        "data": [serialize_task(task, schedule) for task, schedule in rows],
    }


@router.post("", response_model=dict)
async def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = Task(**payload.model_dump(), user_id=user.id)
    db.add(task)
    db.commit()
    db.refresh(task)
    return {"status": "success", "data": serialize_task(task)}


@router.post("/recurring", response_model=dict)
async def create_recurring_task(
    payload: RecurringTaskCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    first_task, schedule = build_recurring_task(
        db,
        user_id=user.id,
        title=payload.title,
        description=payload.description,
        priority=payload.priority,
        due_at=payload.due_at,
        timezone_name=payload.timezone,
        frequency=payload.frequency,
        weekdays=payload.weekdays,
    )
    db.commit()
    db.refresh(first_task)
    db.refresh(schedule)

    return {
        "status": "success",
        "data": {
            "task": serialize_task(first_task, schedule),
            "schedule": RecurringScheduleResponse.model_validate(schedule),
        },
    }


@router.post("/recurring/{schedule_id}/stop")
async def stop_recurring_task(
    schedule_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    schedule = db.scalar(
        select(RecurringSchedule).where(
            RecurringSchedule.id == schedule_id,
            RecurringSchedule.user_id == user.id,
        )
    )
    if schedule is None:
        raise HTTPException(status_code=404, detail="Recurring schedule not found")
    schedule.active = False
    db.commit()
    return {"status": "success", "data": {"id": schedule.id, "active": schedule.active}}


@router.post("/{task_id}/assistant/open")
async def open_task_assistant(
    task_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = get_user_task(db, task_id, user.id)
    conversation = db.scalar(
        select(ChatConversation).where(
            ChatConversation.task_id == task.id,
            ChatConversation.user_id == user.id,
        )
    )
    if conversation is None:
        conversation = ChatConversation(
            user_id=user.id,
            task_id=task.id,
            title=f"Progress: {task.title}"[:120],
        )
        db.add(conversation)
        db.flush()

    messages = list_conversation_messages(db, conversation.id)
    if task.state == "done":
        has_completion_message = any(
            message.role == "assistant" and "marked complete" in message.content.casefold()
            for message in messages
        )
        if not has_completion_message:
            db.add(ChatMessage(
                user_id=user.id,
                conversation_id=conversation.id,
                role="assistant",
                content=f'"{task.title}" is already marked complete. Progress check-ins have stopped.',
                source="task",
            ))
    else:
        db.add(ChatMessage(
            user_id=user.id,
            conversation_id=conversation.id,
            role="assistant",
            content=(
                f'Quick check-in: how much time did you work on "{task.title}" '
                "since your last update, and what did you focus on? "
                "I will help you track progress and plan the next step. "
                'Say "stop this task" when you are ready to mark it complete.'
            ),
            source="task",
        ))
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conversation)
    messages = list_conversation_messages(db, conversation.id)
    return {
        "status": "success",
        "data": {
            "conversation": {"id": conversation.id, "title": conversation.title},
            "messages": [
                {
                    "id": message.id,
                    "role": message.role,
                    "content": message.content,
                    "source": message.source,
                    "created_at": message.created_at.isoformat(),
                }
                for message in messages
            ],
        },
    }


def get_user_task(db: Session, task_id: str, user_id: str) -> Task:
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == user_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


def get_task_schedule(db: Session, task: Task, user_id: str) -> RecurringSchedule | None:
    if task.recurrence_id is None:
        return None
    return db.scalar(
        select(RecurringSchedule).where(
            RecurringSchedule.id == task.recurrence_id,
            RecurringSchedule.user_id == user_id,
        )
    )


@router.patch("/{task_id}")
async def update_task(
    task_id: str,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = get_user_task(db, task_id, user.id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(task, key, value)
    db.commit()
    db.refresh(task)
    return {"status": "success", "data": serialize_task(task, get_task_schedule(db, task, user.id))}


@router.delete("/{task_id}")
async def delete_task(
    task_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = get_user_task(db, task_id, user.id)
    deleted = serialize_task(task, get_task_schedule(db, task, user.id))
    task_conversations = select(ChatConversation.id).where(
        ChatConversation.task_id == task.id,
        ChatConversation.user_id == user.id,
    )
    db.execute(delete(ChatMessage).where(
        ChatMessage.conversation_id.in_(task_conversations)
    ))
    db.execute(delete(ChatConversation).where(
        ChatConversation.task_id == task.id,
        ChatConversation.user_id == user.id,
    ))
    db.delete(task)
    db.commit()
    return {"status": "success", "data": deleted}
