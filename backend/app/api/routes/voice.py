import asyncio
import base64
import json
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
import websockets
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from sarvamai.core.api_error import ApiError
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.websockets import WebSocketState
from websockets.exceptions import WebSocketException

from app.api.dependencies import SESSION_COOKIE_NAME, get_current_user
from app.db.database import SessionLocal, get_db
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

REALTIME_LANGUAGES = {
    "auto", "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN",
    "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN",
}
REALTIME_MODES = {"transcribe", "translate", "verbatim", "translit", "codemix"}
REALTIME_STREAM_TYPES = {"fast", "balanced", "simulated"}
REALTIME_ALLOWED_ORIGINS = {
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://actora.vercel.app",
}


async def _send_realtime_error(ws: WebSocket, message: str) -> None:
    await ws.send_json({
        "event": "error",
        "code": "proxy_error",
        "is_fatal": True,
        "message": message,
    })


def _event_name(raw: str | bytes) -> str | None:
    try:
        event = json.loads(raw).get("event")
    except (json.JSONDecodeError, UnicodeDecodeError, TypeError):
        return None
    return event if isinstance(event, str) else None


async def _pump_realtime_audio(browser: WebSocket, sarvam) -> None:
    browser_ended = asyncio.Event()

    async def browser_to_sarvam() -> None:
        while True:
            message = await browser.receive()
            if message["type"] == "websocket.disconnect":
                return
            audio = message.get("bytes")
            text = message.get("text")
            if audio:
                await sarvam.send(json.dumps({
                    "event": "audio_input",
                    "audio": base64.b64encode(audio).decode("ascii"),
                }))
            elif text:
                if _event_name(text) == "end":
                    await sarvam.send(json.dumps({"event": "end"}))
                    browser_ended.set()
                    return

    async def sarvam_to_browser() -> None:
        async for raw in sarvam:
            await browser.send_text(raw if isinstance(raw, str) else raw.decode())
            if _event_name(raw) == "session.end":
                return

    to_sarvam = asyncio.create_task(browser_to_sarvam())
    to_browser = asyncio.create_task(sarvam_to_browser())
    try:
        done, _ = await asyncio.wait(
            {to_sarvam, to_browser},
            return_when=asyncio.FIRST_COMPLETED,
        )
        if to_sarvam in done and browser_ended.is_set() and not to_browser.done():
            try:
                await asyncio.wait_for(to_browser, timeout=5)
            except asyncio.TimeoutError:
                pass
        for task in done:
            if not task.cancelled():
                task.result()
    finally:
        for task in (to_sarvam, to_browser):
            if not task.done():
                task.cancel()
        await asyncio.gather(to_sarvam, to_browser, return_exceptions=True)


@router.websocket("/voice/transcribe")
async def voice_transcribe(ws: WebSocket) -> None:
    origin = ws.headers.get("origin", "").rstrip("/")
    allowed_origins = REALTIME_ALLOWED_ORIGINS | {settings.frontend_url.rstrip("/")}
    if origin not in allowed_origins:
        await ws.close(code=1008)
        return

    await ws.accept()
    if SessionLocal is None:
        await _send_realtime_error(ws, "The database is not configured.")
        await ws.close()
        return
    try:
        with SessionLocal() as db:
            get_current_user(
                session_token=ws.cookies.get(SESSION_COOKIE_NAME),
                db=db,
            )
    except HTTPException as error:
        await _send_realtime_error(ws, error.detail)
        await ws.close(code=4401)
        return

    if not settings.sarvam_api_key:
        await _send_realtime_error(ws, "SARVAM_API_KEY is not set on the server.")
        await ws.close()
        return

    params = {
        "language_code": ws.query_params.get("language_code", "auto"),
        "model": "saaras:v4",
        "stream_type": ws.query_params.get("stream_type", "balanced"),
        "mode": ws.query_params.get("mode", "transcribe"),
        "encoding": "linear16",
        "sample_rate": "16000",
        "endpointing": "vad",
    }
    if (
        params["language_code"] not in REALTIME_LANGUAGES
        or params["mode"] not in REALTIME_MODES
        or params["stream_type"] not in REALTIME_STREAM_TYPES
    ):
        await _send_realtime_error(ws, "Unsupported transcription options.")
        await ws.close(code=1008)
        return

    url = f"{settings.sarvam_ws_url}?{urlencode(params)}"
    try:
        async with websockets.connect(
            url,
            additional_headers={"API-SUBSCRIPTION-KEY": settings.sarvam_api_key},
        ) as sarvam:
            await _pump_realtime_audio(ws, sarvam)
    except (WebSocketException, OSError, asyncio.TimeoutError):
        await _send_realtime_error(
            ws,
            "Could not connect to Sarvam real-time transcription. Check the API key and network, then try again.",
        )
    except WebSocketDisconnect:
        pass
    finally:
        if ws.client_state != WebSocketState.DISCONNECTED:
            await ws.close()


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
