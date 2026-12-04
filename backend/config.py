"""Application settings, read once from environment variables (and backend/.env)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent

load_dotenv(BASE_DIR / ".env")


def _int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw)
    except ValueError as exc:
        raise RuntimeError(f"Environment variable {name} must be an integer, got {raw!r}") from exc


def _list(name: str, default: str) -> tuple[str, ...]:
    raw = os.getenv(name, default)
    return tuple(item.strip() for item in raw.split(",") if item.strip())


@dataclass(frozen=True)
class Settings:
    groq_api_key: str | None
    chat_model: str
    stt_model: str
    system_prompt: str
    groq_timeout_seconds: int

    allowed_origins: tuple[str, ...]

    vosk_model_dir: Path
    piper_model_path: Path

    max_history_messages: int
    max_sessions: int
    session_ttl_seconds: int

    max_text_chars: int
    max_audio_bytes: int
    max_stream_seconds: int

    log_level: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            groq_api_key=os.getenv("GROQ_API_KEY") or None,
            chat_model=os.getenv("CHAT_MODEL", "openai/gpt-oss-20b"),
            stt_model=os.getenv("STT_MODEL", "whisper-large-v3-turbo"),
            system_prompt=os.getenv(
                "SYSTEM_PROMPT", "You are a voice assistant. Keep replies short."
            ),
            groq_timeout_seconds=_int("GROQ_TIMEOUT_SECONDS", 30),
            allowed_origins=_list(
                "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
            ),
            vosk_model_dir=Path(os.getenv("VOSK_MODEL_DIR", str(BASE_DIR / "model"))),
            piper_model_path=Path(
                os.getenv(
                    "PIPER_MODEL_PATH", str(BASE_DIR / "models" / "en_US-amy-medium.onnx")
                )
            ),
            max_history_messages=_int("MAX_HISTORY_MESSAGES", 20),
            max_sessions=_int("MAX_SESSIONS", 1000),
            session_ttl_seconds=_int("SESSION_TTL_SECONDS", 3600),
            max_text_chars=_int("MAX_TEXT_CHARS", 2000),
            # 16 kHz mono 16-bit is 32 KB/s, so 10 MB is about 5 minutes of audio.
            max_audio_bytes=_int("MAX_AUDIO_BYTES", 10 * 1024 * 1024),
            max_stream_seconds=_int("MAX_STREAM_SECONDS", 300),
            log_level=os.getenv("LOG_LEVEL", "INFO").upper(),
        )
