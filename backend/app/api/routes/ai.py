from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.database import get_db
from app.models import ChatMessage, User
from app.services.chat_history import clear_chat_messages, list_chat_messages, save_chat_turn
from app.services.llm import LLMService
from app.core.config import settings

router = APIRouter()

class ChatRequest(BaseModel):
    prompt: str
    max_tokens: Optional[int] = 512

class ChatResponse(BaseModel):
    status: str
    message: str
    data: Optional[dict] = None


class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    role: str
    content: str
    source: str
    created_at: datetime


llm = LLMService()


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
    try:
        result = await llm.generate(request.prompt, request.max_tokens)
        assistant_text = (
            result.get("choices", [{}])[0].get("message", {}).get("content", "")
            if isinstance(result, dict)
            else ""
        )
        if not assistant_text:
            raise HTTPException(status_code=502, detail="AI did not return a response")
        save_chat_turn(db, user.id, request.prompt, assistant_text)
        return ChatResponse(status="success", message="AI response generated", data=result)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
