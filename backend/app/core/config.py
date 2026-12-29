from pathlib import Path

from pydantic_settings import BaseSettings
from pydantic_settings import SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
    )
    app_name: str = "ACTORA"
    app_env: str = "development"
    vercel_env: str = ""
    debug: bool = True
    database_url: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai/v1"
    sarvam_ws_url: str = "wss://api.sarvam.ai/speech-to-text-realtime/ws"
    sarvam_api_key: str = ""
    sarvam_llm_model: str = "sarvam-105b"
    sarvam_stt_model: str = "saaras:v4"
    sarvam_tts_model: str = "bulbul:v4-flash"
    sarvam_tts_speaker: str = "shubh_enhi_ads"
    frontend_url: str = "http://localhost:5173"

settings = Settings()
