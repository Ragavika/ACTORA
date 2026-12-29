from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.database import get_db
from app.models import ChatConversation, ChatMessage, Task, User
from app.services.chat_history import (
    clear_chat_messages,
    create_chat_conversation,
    ensure_legacy_chat_conversation,
    list_chat_conversations,
    list_chat_messages,
    list_conversation_messages,
    save_chat_turn,
)
from app.services.llm import LLMService
from app.core.config import settings

router = APIRouter()

class ChatRequest(BaseModel):
    prompt: str
    max_tokens: Optional[int] = 512
    conversation_id: str | None = None


class ChatConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    created_at: datetime
    updated_at: datetime


class ChatConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=120)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("Chat title cannot be empty.")
        return title


class ChatResponse(BaseModel):
    status: str
    message: str
    data: Optional[dict] = None
    conversation: ChatConversationResponse | None = None
    task_state: str | None = None

class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    role: str
    content: str
    source: str
    created_at: datetime


llm = LLMService()


def is_task_stop_request(prompt: str) -> bool:
    normalized = " ".join(
        "".join(character if character.isalnum() else " " for character in prompt.casefold()).split()
    )
    return normalized in {
        "stop this task",
        "stop task",
        "i am done with this task",
        "im done with this task",
        "mark this task complete",
        "complete this task",
        "finish this task",
    }


def build_task_prompt(task: Task, history: list[ChatMessage], latest_prompt: str) -> str:
    recent_history = history[-16:]
    history_text = "\n".join(
        f"{message.role}: {message.content[:1500]}" for message in recent_history
    )
    return (
        "You are Actora's task progress assistant. Use the user's task details and conversation "
        "history to track what they have done, acknowledge their reported time, and suggest one "
        "practical next step. Do not invent progress. If the task is complete, congratulate them "
        "and do not continue check-ins.\n\n"
        f"Task: {task.title}\n"
        f"Description and schedule: {task.description or 'No description provided.'}\n"
        f"Current task state: {task.state}\n\n"
        f"Conversation so far:\n{history_text or '(No previous progress updates.)'}\n\n"
        f"Latest user message: {latest_prompt}"
    )


def get_user_conversation(
    db: Session,
    conversation_id: str,
    user_id: str,
) -> ChatConversation | None:
    return db.scalar(
        select(ChatConversation).where(
            ChatConversation.id == conversation_id,
            ChatConversation.user_id == user_id,
        )
    )


@router.get("/ai/history")
async def ai_history(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return {
        "status": "success",
        "data": [
            ChatMessageResponse.model_validate(message)
            for message in list_chat_messages(db, user.id)
        ],
    }


@router.get("/ai/conversations")
async def ai_conversations(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ensure_legacy_chat_conversation(db, user.id)
    return {
        "status": "success",
        "data": [
            ChatConversationResponse.model_validate(conversation)
            for conversation in list_chat_conversations(db, user.id)
        ],
    }


@router.post("/ai/conversations")
async def create_ai_conversation(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = create_chat_conversation(db, user.id)
    db.commit()
    db.refresh(conversation)
    return {
        "status": "success",
        "data": ChatConversationResponse.model_validate(conversation),
    }


@router.get("/ai/conversations/{conversation_id}/messages")
async def ai_conversation_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = get_user_conversation(db, conversation_id, user.id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {
        "status": "success",
        "data": [
            ChatMessageResponse.model_validate(message)
            for message in list_conversation_messages(db, conversation.id)
        ],
    }


@router.patch("/ai/conversations/{conversation_id}")
async def rename_ai_conversation(
    conversation_id: str,
    payload: ChatConversationUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = get_user_conversation(db, conversation_id, user.id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    if conversation.task_id is not None:
        raise HTTPException(status_code=409, detail="Task progress chats cannot be renamed.")
    conversation.title = payload.title
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conversation)
    return {
        "status": "success",
        "data": ChatConversationResponse.model_validate(conversation),
    }


@router.delete("/ai/conversations/{conversation_id}")
async def delete_ai_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = get_user_conversation(db, conversation_id, user.id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    if conversation.task_id is not None:
        raise HTTPException(status_code=409, detail="Task progress chats are deleted with their task.")
    db.execute(
        delete(ChatMessage).where(
            ChatMessage.conversation_id == conversation.id,
            ChatMessage.user_id == user.id,
        )
    )
    db.delete(conversation)
    db.commit()
    return {"status": "success", "message": "Chat deleted"}


@router.delete("/ai/history")
async def clear_ai_history(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    clear_chat_messages(db, user.id)
    return {"status": "success", "message": "Chat history cleared"}


@router.post("/ai/chat", response_model=ChatResponse)
async def ai_chat(
    request: ChatRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = (
        get_user_conversation(db, request.conversation_id, user.id)
        if request.conversation_id
        else create_chat_conversation(db, user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")

    task = None
    if conversation.task_id is not None:
        task = db.scalar(
            select(Task).where(Task.id == conversation.task_id, Task.user_id == user.id)
        )
        if task is None:
            raise HTTPException(status_code=404, detail="Task not found")
        if is_task_stop_request(request.prompt):
            assistant_text = f'"{task.title}" is now marked complete. I will stop progress check-ins for this task.'
            task.state = "done"
            save_chat_turn(
                db,
                user.id,
                request.prompt,
                assistant_text,
                source="task",
                conversation_id=conversation.id,
            )
            return ChatResponse(
                status="success",
                message="Task marked complete",
                data={"choices": [{"message": {"content": assistant_text}}]},
                conversation=ChatConversationResponse.model_validate(conversation),
                task_state=task.state,
            )
        if task.state == "done":
            raise HTTPException(status_code=409, detail="This task is complete and progress tracking has stopped.")

    if not settings.sarvam_api_key:
        raise HTTPException(status_code=400, detail="Sarvam API key not configured")
    try:
        prompt = request.prompt
        if task is not None:
            prompt = build_task_prompt(
                task,
                list_conversation_messages(db, conversation.id),
                request.prompt,
            )
        result = await llm.generate(prompt, request.max_tokens)
        assistant_text = (
            result.get("choices", [{}])[0].get("message", {}).get("content", "")
            if isinstance(result, dict)
            else ""
        )
        if not assistant_text:
            raise HTTPException(status_code=502, detail="AI did not return a response")
        save_chat_turn(
            db,
            user.id,
            request.prompt,
            assistant_text,
            source="task" if task is not None else "text",
            conversation_id=conversation.id,
        )
        return ChatResponse(
            status="success",
            message="AI response generated",
            data=result,
            conversation=ChatConversationResponse.model_validate(conversation),
            task_state=task.state if task is not None else None,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
