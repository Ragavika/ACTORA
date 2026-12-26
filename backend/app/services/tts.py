import httpx
from sarvamai import AsyncSarvamAI

from app.core.config import settings


class TTSService:
    def __init__(self):
        self.model = settings.sarvam_tts_model

    async def synthesize(self, text: str, language_code: str):
        async with httpx.AsyncClient(timeout=120.0) as http_client:
            client = AsyncSarvamAI(
                api_subscription_key=settings.sarvam_api_key,
                httpx_client=http_client,
            )
            response = await client.text_to_speech.convert(
                text=text,
                language_code=language_code,
                speaker=settings.sarvam_tts_speaker,
                model=self.model,
                output_audio_codec="wav",
            )
        return response.model_dump(exclude_none=True)
