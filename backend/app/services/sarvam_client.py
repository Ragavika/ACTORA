import httpx
from app.core.config import settings

class SarvamClient:
    def __init__(self):
        self.api_key = settings.sarvam_api_key
        self.base_url = settings.sarvam_base_url.rstrip("/")
        self.headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}

    async def post(self, endpoint, json=None, **kwargs):
        url = f"{self.base_url}/{endpoint.lstrip('/')}"
        async with httpx.AsyncClient(headers=self.headers, timeout=120.0) as client:
            response = await client.post(url, json=json, **kwargs)
            response.raise_for_status()
            return response.json()

    async def get(self, endpoint, **kwargs):
        url = f"{self.base_url}/{endpoint.lstrip('/')}"
        async with httpx.AsyncClient(headers=self.headers, timeout=120.0) as client:
            response = await client.get(url, **kwargs)
            response.raise_for_status()
            return response.json()
