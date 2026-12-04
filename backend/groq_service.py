"""Thin wrapper around the Groq API: chat replies and speech transcription."""

from __future__ import annotations

import logging

from groq import Groq, GroqError

logger = logging.getLogger(__name__)


class UpstreamError(Exception):
    """The Groq API call failed (network, timeout, rate limit, or server error)."""


def has_words(text: str) -> bool:
    """True if the text contains at least one letter or digit."""
    return any(ch.isalnum() for ch in text)


class GroqService:
    def __init__(
        self,
        api_key: str,
        chat_model: str,
        stt_model: str,
        system_prompt: str,
        timeout_seconds: int,
    ) -> None:
        self._client = Groq(api_key=api_key, timeout=timeout_seconds, max_retries=2)
        self._chat_model = chat_model
        self._stt_model = stt_model
        self._system_prompt = {"role": "system", "content": system_prompt}

    def chat(self, history: list[dict]) -> str:
        """Return the assistant's reply to the conversation so far."""
        try:
            response = self._client.chat.completions.create(
                model=self._chat_model,
                messages=[self._system_prompt, *history],
            )
        except GroqError as exc:
            logger.warning("Chat request failed: %r", exc)
            raise UpstreamError("Chat request failed") from exc

        return (response.choices[0].message.content or "").strip()

    def transcribe(self, wav_bytes: bytes) -> str:
        """Transcribe English speech from a WAV file.

        Whisper returns text like "." for silence or noise; that is reported as "".
        """
        try:
            result = self._client.audio.transcriptions.create(
                file=("audio.wav", wav_bytes),
                model=self._stt_model,
                language="en",
                response_format="json",
            )
        except GroqError as exc:
            logger.warning("Transcription request failed: %r", exc)
            raise UpstreamError("Transcription failed") from exc

        text = (result.text or "").strip()
        return text if has_words(text) else ""
