from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
import httpx
from sarvamai.core.api_error import ApiError
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models import ChatMessage, Task
from app.services.stt import STTService
from app.services.llm import LLMService
from app.services.tts import TTSService
from app.core.config import settings

router = APIRouter()

stt = STTService()
llm = LLMService()
tts = TTSService()


def _voice_response(task: Task, transcription: str, plan=None, audio_base64=None, warning=None):
    result = {
        "status": "partial" if warning else "success",
        "transcription": transcription,
        "plan": plan,
        "audio_base64": audio_base64,
        "audio_content_type": "audio/wav" if audio_base64 else None,
        "task": {
            "id": task.id,
            "title": task.title,
            "priority": task.priority,
            "due": task.due,
            "state": task.state,
        },
    }
    if warning:
        result["warning"] = warning
    return result


@router.post("/voice/process")
async def voice_process(audio: UploadFile = File(None), db: Session = Depends(get_db)):
    if not settings.sarvam_api_key:
        raise HTTPException(status_code=400, detail="Sarvam API key not configured")
    if not audio:
        raise HTTPException(status_code=400, detail="No audio provided")
    contents = await audio.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Audio recording is empty")

    stt_result = await stt.transcribe(
        contents,
        audio.filename or "recording.webm",
        audio.content_type or "application/octet-stream",
    )
    user_text = stt_result.get("transcript", "").strip()
    if not user_text:
        raise HTTPException(status_code=422, detail="Could not transcribe audio")

    task_title = user_text if len(user_text) <= 500 else f"{user_text[:497]}..."
    task = Task(title=task_title, priority="Medium", due="Today", state="pending")
    db.add(task)
    db.add(ChatMessage(role="user", content=user_text, source="voice"))
    db.commit()
    db.refresh(task)

    try:
        llm_result = await llm.generate(f"User said: {user_text}. Provide an actionable plan.")
    except httpx.HTTPError:
        return _voice_response(
            task,
            user_text,
            warning="Task saved, but AI planning is unavailable.",
        )

    plan_text = llm_result.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not plan_text:
        return _voice_response(
            task,
            user_text,
            warning="Task saved, but AI did not return an action plan.",
        )

    db.add(ChatMessage(role="assistant", content=plan_text, source="voice"))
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
        )

    audios = tts_result.get("audios") or []
    if not audios or not audios[0]:
        return _voice_response(
            task,
            user_text,
            llm_result,
            warning="Task and plan saved, but no audio was generated.",
        )

    return _voice_response(task, user_text, llm_result, audios[0])
