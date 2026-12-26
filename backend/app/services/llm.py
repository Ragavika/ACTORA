from app.services.sarvam_client import SarvamClient
from app.core.config import settings

class LLMService:
    def __init__(self):
        self.client = SarvamClient()
        self.model = settings.sarvam_llm_model

    async def generate(self, prompt: str, max_tokens: int = 512):
        payload = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": max_tokens,
        }
        return await self.client.post("chat/completions", json=payload)
