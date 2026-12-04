"""Local speech models: Vosk for live transcription, Piper for text-to-speech."""

from __future__ import annotations

import io
import logging
import wave
from pathlib import Path

from piper import PiperVoice
from vosk import KaldiRecognizer, Model, SetLogLevel

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000  # Hz, mono 16-bit PCM expected on the WebSocket


class SpeechEngine:
    def __init__(self, vosk_model: Model, piper_voice: PiperVoice) -> None:
        self._vosk_model = vosk_model
        self._piper_voice = piper_voice

    @classmethod
    def load(cls, vosk_model_dir: Path, piper_model_path: Path) -> "SpeechEngine":
        """Load both models once at startup, failing fast with a clear message."""
        if not vosk_model_dir.is_dir():
            raise RuntimeError(f"Vosk model folder not found: {vosk_model_dir}")
        if not piper_model_path.is_file():
            raise RuntimeError(f"Piper voice model not found: {piper_model_path}")

        SetLogLevel(-1)  # Vosk logs every model file it loads; keep startup quiet
        logger.info("Loading Vosk model from %s", vosk_model_dir)
        vosk_model = Model(str(vosk_model_dir))
        logger.info("Loading Piper voice from %s", piper_model_path)
        piper_voice = PiperVoice.load(str(piper_model_path))
        return cls(vosk_model, piper_voice)

    def new_recognizer(self) -> KaldiRecognizer:
        """A fresh streaming recognizer; use one per WebSocket connection."""
        return KaldiRecognizer(self._vosk_model, SAMPLE_RATE)

    def synthesize(self, text: str) -> bytes:
        """Speak ``text`` and return a complete WAV file."""
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav_file:
            self._piper_voice.synthesize_wav(text, wav_file)
        return buffer.getvalue()
