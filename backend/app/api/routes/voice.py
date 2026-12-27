import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
import httpx
from sarvamai.core.api_error import ApiError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.database import get_db
from app.models import ChatConversation, ChatMessage, Task, User
from app.services.stt import STTService
from app.services.llm import LLMService
from app.services.tts import TTSService
from app.services.task_scheduling import create_recurring_task
from app.services.chat_history import (
    NEW_CHAT_TITLE,
    chat_title_from_message,
    create_chat_conversation,
)
from app.core.config import settings

router = APIRouter()

stt = STTService()
llm = LLMService()
tts = TTSService()


def _voice_response(
    task: Task,
    transcription: str,
    plan=None,
    audio_base64=None,
    warning=None,
    schedule=None,
    conversation=None,
):
    due_at = task.due_at
    if due_at is not None and due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=timezone.utc)
    result = {
        "status": "partial" if warning else "success",
        "transcription": transcription,
        "plan": plan,
        "audio_base64": audio_base64,
        "audio_content_type": "audio/wav" if audio_base64 else None,
        "conversation": (
            {"id": conversation.id, "title": conversation.title}
            if conversation
            else None
        ),
        "task": {
            "id": task.id,
            "title": task.title,
            "priority": task.priority,
            "due": task.due,
            "due_at": due_at.isoformat() if due_at else None,
            "state": task.state,
            "recurrence_id": task.recurrence_id,
            "recurrence_frequency": schedule.frequency if schedule else None,
            "recurrence_active": schedule.active if schedule else False,
        },
    }
    if warning:
        result["warning"] = warning
    return result


@router.post("/voice/process")
async def voice_process(
    audio: UploadFile = File(None),
    due_at: datetime | None = Form(None),
    timezone_name: str | None = Form(default=None, alias="timezone"),
    frequency: str = Form("none"),
    weekdays: str = Form("[]"),
    conversation_id: str | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not settings.sarvam_api_key:
        raise HTTPException(status_code=400, detail="Sarvam API key not configured")
    if not audio:
        raise HTTPException(status_code=400, detail="No audio provided")
    contents = await audio.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Audio recording is empty")

    try:
        stt_result = await stt.transcribe(
            contents,
            audio.filename or "recording.webm",
            audio.content_type or "application/octet-stream",
        )
    except ApiError as error:
        error_details = error.body.get("error") if isinstance(error.body, dict) else None
        provider_message = error_details.get("message") if isinstance(error_details, dict) else None
        detail = (
            f"Speech transcription failed (Sarvam status {error.status_code}): {provider_message[:300]}"
            if isinstance(provider_message, str) and provider_message.strip()
            else f"Speech transcription failed (Sarvam status {error.status_code}). Check the audio format and Sarvam settings."
        )
        raise HTTPException(
            status_code=502,
            detail=detail,
        ) from error
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=502,
            detail="Could not reach the speech transcription service. Please try again.",
        ) from error

    user_text = stt_result.get("transcript", "").strip()
    if not user_text:
        raise HTTPException(status_code=422, detail="Could not transcribe audio")

    task_title = user_text if len(user_text) <= 500 else f"{user_text[:497]}..."
    conversation = (
        db.scalar(
            select(ChatConversation).where(
                ChatConversation.id == conversation_id,
                ChatConversation.user_id == user.id,
            )
        )
        if conversation_id
        else create_chat_conversation(db, user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    if conversation.title == NEW_CHAT_TITLE:
        conversation.title = chat_title_from_message(user_text)
    conversation.updated_at = datetime.now(timezone.utc)

    schedule = None
    if frequency == "none":
        task = Task(
            user_id=user.id,
            title=task_title,
            priority="Medium",
            due="Scheduled" if due_at else "Today",
            due_at=due_at.astimezone(timezone.utc) if due_at else None,
            state="pending",
        )
        db.add(task)
    else:
        if not due_at or not timezone_name:
            raise HTTPException(status_code=422, detail="Recurring voice tasks require a deadline and timezone.")
        try:
            selected_weekdays = json.loads(weekdays)
        except json.JSONDecodeError as error:
            raise HTTPException(status_code=422, detail="Choose valid repeat weekdays.") from error
        if not isinstance(selected_weekdays, list) or any(type(day) is not int for day in selected_weekdays):
            raise HTTPException(status_code=422, detail="Choose valid repeat weekdays.")
        task, schedule = create_recurring_task(
            db,
            user_id=user.id,
            title=task_title,
            priority="Medium",
            due_at=due_at,
            timezone_name=timezone_name,
            frequency=frequency,
            weekdays=selected_weekdays,
        )
    db.add(task)
    db.add(ChatMessage(
        user_id=user.id,
        conversation_id=conversation.id,
        role="user",
        content=user_text,
        source="voice",
    ))
    db.commit()
    db.refresh(task)

    try:
        llm_result = await llm.generate(f"User said: {user_text}. Provide an actionable plan.")
    except httpx.HTTPError:
        return _voice_response(
            task,
            user_text,
            warning="Task saved, but AI planning is unavailable.",
            schedule=schedule,
            conversation=conversation,
        )

    plan_text = llm_result.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not plan_text:
        return _voice_response(
            task,
            user_text,
            warning="Task saved, but AI did not return an action plan.",
            schedule=schedule,
            conversation=conversation,
        )

    conversation.updated_at = datetime.now(timezone.utc)
    db.add(ChatMessage(
        user_id=user.id,
        conversation_id=conversation.id,
        role="assistant",
        content=plan_text,
        source="voice",
    ))
    db.commit()

    language_code = stt_result.get("language_code")
    supported_languages = {
        "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN",
        "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN",
    }
    if language_code not in supported_languages:
        language_code = "en-IN"
    try:
        tts_result = await tts.synthesize(plan_text[:2500], language_code)
    except (ApiError, httpx.HTTPError):
        return _voice_response(
            task,
            user_text,
            llm_result,
            warning="Task and plan saved, but voice playback is unavailable.",
            schedule=schedule,
            conversation=conversation,
        )

    audios = tts_result.get("audios") or []
    if not audios or not audios[0]:
        return _voice_response(
            task,
            user_text,
            llm_result,
            warning="Task and plan saved, but no audio was generated.",
            schedule=schedule,
            conversation=conversation,
        )

    return _voice_response(
        task,
        user_text,
        llm_result,
        audios[0],
        schedule=schedule,
        conversation=conversation,
    )
