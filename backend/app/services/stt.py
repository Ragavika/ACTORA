import httpx
from sarvamai import AsyncSarvamAI

from app.core.config import settings


class STTService:
    def __init__(self):
        self.model = settings.sarvam_stt_model

    async def transcribe(self, audio_data: bytes, filename: str, content_type: str):
        async with httpx.AsyncClient(timeout=120.0) as http_client:
            client = AsyncSarvamAI(
                api_subscription_key=settings.sarvam_api_key,
                httpx_client=http_client,
            )
            response = await client.speech_to_text.transcribe(
                file=(filename, audio_data, content_type),
                model=self.model,
                mode="transcribe",
            )
        return response.model_dump(exclude_none=True)
