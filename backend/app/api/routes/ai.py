from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.database import get_db
from app.models import ChatConversation, ChatMessage, User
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

class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    role: str
    content: str
    source: str
    created_at: datetime


llm = LLMService()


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
    if not settings.sarvam_api_key:
        raise HTTPException(status_code=400, detail="Sarvam API key not configured")
    conversation = (
        get_user_conversation(db, request.conversation_id, user.id)
        if request.conversation_id
        else create_chat_conversation(db, user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    try:
        result = await llm.generate(request.prompt, request.max_tokens)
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
            conversation_id=conversation.id,
        )
        return ChatResponse(
            status="success",
            message="AI response generated",
            data=result,
            conversation=ChatConversationResponse.model_validate(conversation),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
