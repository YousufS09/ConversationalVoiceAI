"""Conversational Voice AI: HTTP and WebSocket API.

Endpoints
    GET  /health      liveness and configuration check
    POST /transcribe  WAV audio -> text (Groq Whisper)
    POST /process     text -> assistant reply (Groq chat), per-session history
    POST /tts         text -> WAV speech (Piper, local)
    WS   /ws          16 kHz PCM stream -> live transcript (Vosk, local)
"""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from config import Settings
from groq_service import GroqService, UpstreamError
from sessions import SessionStore
from speech import SAMPLE_RATE, SpeechEngine

settings = Settings.from_env()

logging.basicConfig(
    level=settings.log_level,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("voice")

MAX_WS_CHUNK_BYTES = 64 * 1024  # one audio frame from the browser is ~4 KB


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.speech = SpeechEngine.load(settings.vosk_model_dir, settings.piper_model_path)
    app.state.sessions = SessionStore(
        max_sessions=settings.max_sessions,
        max_messages=settings.max_history_messages,
        ttl_seconds=settings.session_ttl_seconds,
    )
    if settings.groq_api_key:
        app.state.groq = GroqService(
            api_key=settings.groq_api_key,
            chat_model=settings.chat_model,
            stt_model=settings.stt_model,
            system_prompt=settings.system_prompt,
            timeout_seconds=settings.groq_timeout_seconds,
        )
    else:
        app.state.groq = None
        logger.warning("GROQ_API_KEY is not set: /transcribe and /process will return 503")

    logger.info("Ready (chat model %s, transcription model %s)", settings.chat_model, settings.stt_model)
    yield


app = FastAPI(title="Conversational Voice AI", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


# ---------------- request models ----------------

class ProcessBody(BaseModel):
    text: str = Field(min_length=1, max_length=settings.max_text_chars)
    session_id: str = Field(
        default="default", min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$"
    )


class SpeakBody(BaseModel):
    text: str = Field(min_length=1, max_length=settings.max_text_chars)


def _groq(request: Request) -> GroqService:
    groq = request.app.state.groq
    if groq is None:
        raise HTTPException(status_code=503, detail="GROQ_API_KEY is not configured on the server.")
    return groq


# ---------------- routes ----------------

@app.get("/health")
def health(request: Request):
    return {"status": "ok", "llm_configured": request.app.state.groq is not None}


@app.post("/process")
def process(body: ProcessBody, request: Request):
    groq = _groq(request)

    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Text is empty.")

    sessions: SessionStore = request.app.state.sessions
    user_message = {"role": "user", "content": text}
    history = sessions.history(body.session_id) + [user_message]

    try:
        reply = groq.chat(history)
    except UpstreamError:
        raise HTTPException(status_code=502, detail="The language model request failed. Try again.")

    # Only store the turn once it has been answered.
    sessions.append(body.session_id, user_message, {"role": "assistant", "content": reply})
    return {"reply": reply}


@app.post("/transcribe")
async def transcribe(request: Request):
    groq = _groq(request)
    limit = settings.max_audio_bytes

    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise HTTPException(status_code=413, detail="Audio is too large.")

    audio = bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio) > limit:
            raise HTTPException(status_code=413, detail="Audio is too large.")

    if not audio:
        return {"text": ""}

    try:
        text = await run_in_threadpool(groq.transcribe, bytes(audio))
    except UpstreamError:
        raise HTTPException(status_code=502, detail="Transcription failed. Try again.")
    return {"text": text}


@app.post("/tts")
def tts(body: SpeakBody, request: Request):
    speech: SpeechEngine = request.app.state.speech
    try:
        audio = speech.synthesize(body.text.strip())
    except Exception:
        logger.exception("Speech synthesis failed")
        raise HTTPException(status_code=500, detail="Speech synthesis failed.")
    return Response(content=audio, media_type="audio/wav")


@app.websocket("/ws")
async def live_transcript(websocket: WebSocket):
    """Stream 16 kHz mono PCM16 in; get PARTIAL:/FINAL: text out.

    Send the text "EOF" when recording stops: the server flushes the last
    words as FINAL:, sends DONE, and closes.
    """
    await websocket.accept()
    recognizer = websocket.app.state.speech.new_recognizer()
    max_stream_bytes = settings.max_stream_seconds * SAMPLE_RATE * 2
    received = 0

    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                return

            if message.get("text") == "EOF":
                final = json.loads(await asyncio.to_thread(recognizer.FinalResult)).get("text", "")
                if final:
                    await websocket.send_text("FINAL:" + final)
                await websocket.send_text("DONE")
                await websocket.close()
                return

            chunk = message.get("bytes")
            if not chunk:
                continue

            received += len(chunk)
            if len(chunk) > MAX_WS_CHUNK_BYTES or received > max_stream_bytes:
                await websocket.close(code=1009, reason="Audio stream too large")
                return

            if await asyncio.to_thread(recognizer.AcceptWaveform, chunk):
                text = json.loads(recognizer.Result()).get("text", "")
                if text:
                    await websocket.send_text("FINAL:" + text)
            else:
                text = json.loads(recognizer.PartialResult()).get("partial", "")
                if text:
                    await websocket.send_text("PARTIAL:" + text)

    except WebSocketDisconnect:
        return
    except Exception:
        logger.exception("Live transcript stream failed")
        try:
            await websocket.close(code=1011)
        except RuntimeError:
            pass  # already closed
