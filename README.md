# Conversational Voice AI

A hands-free voice assistant. Click once to start a conversation, then just talk: each question is sent when you pause, a Groq-hosted LLM writes a short reply, the reply is read aloud with a local text-to-speech voice, and the mic reopens for your next question.

## How it works

1. **Live transcript (local):** while you speak, the browser streams 16 kHz PCM audio over a WebSocket (`/ws`) to the backend, which shows a live transcript with [Vosk](https://alphacephei.com/vosk/).
2. **Turn end:** after about 1.2 s of silence your turn ends. If Vosk heard no real words (silence or background noise), nothing is sent and the mic keeps listening.
3. **Final transcript (cloud):** the full recording is sent to `/transcribe`, which uses Groq Whisper (`whisper-large-v3-turbo`) for an accurate transcript. If that fails, the Vosk transcript is used.
4. **Reply (cloud):** the transcript is sent to `/process`, which calls the Groq chat API. Each conversation has its own history on the server.
5. **Speech (local):** the reply is spoken with [Piper](https://github.com/rhasspy/piper), one sentence at a time; the next sentence is synthesized while the current one plays. Markdown symbols are removed before speaking. Then the mic reopens.
6. **Interrupting:** while the reply plays, the mic keeps watching. If it hears at least two words that are not the assistant's own voice leaking back from the speakers, the reply stops and what you said becomes your next question.

Your recorded audio and transcripts are sent to Groq. Speech synthesis and the live transcript stay on your machine.

## Project layout

```
backend/
  app.py               HTTP and WebSocket routes
  config.py            settings from environment variables
  groq_service.py      Groq chat and transcription client
  speech.py            Vosk and Piper models
  sessions.py          bounded in-memory conversation history
  tests/               pytest suite (no API key needed)
  model/               Vosk English model
  models/              Piper voice en_US-amy-medium
frontend/
  src/
    App.tsx                    page layout and conversation state
    hooks/useConversation.ts   hands-free turn-taking, interruptions, typed questions
    hooks/useServerStatus.ts   polls /health for the status pill
    lib/api.ts                 backend calls with timeouts
    lib/speaker.ts             sentence-by-sentence playback with cancel
    lib/speechText.ts          Markdown to plain text for the voice
    lib/earcons.ts             mic open and close sound cues
    lib/storage.ts             saves the conversation in the browser
    lib/audio.ts               resampling, PCM and WAV encoding
    lib/speechGate.ts          tells real speech from noise and from echo
    lib/mic-processor.js       AudioWorklet that captures the mic
    components/                TopBar, MessageList, VoiceDock, ErrorBoundary
.github/workflows/ci.yml       tests, lint and build on every push
```

## Prerequisites

- Python 3.11
- Node.js 24 (npm included)
- A Groq API key from https://console.groq.com

## Setup

### 1. Backend

From the project root:

```
cd backend
copy .env.example .env
```

Open `backend/.env` and set `GROQ_API_KEY`. Never commit `.env`; it is listed in `.gitignore`.

```
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --port 8000
```

The server is ready when it logs `Ready`. Check it with http://127.0.0.1:8000/health.

### 2. Frontend

In a second terminal, from the project root:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Using it

1. Click the microphone once and allow microphone access. A rising tone means the mic is open.
2. Ask your question, then pause. It is sent automatically, with a falling tone.
3. Your question and the reply appear in the conversation, and the reply is spoken.
4. When the reply finishes, the mic reopens for your next question. To cut a reply short, start talking.
5. Click the microphone again to end the conversation. It also pauses after 8 s with no speech.

You can also type a question in the box under the microphone. Typed questions get a written reply that is not spoken; typing is paused during a voice conversation.

Replies are formatted (lists, bold, code, tables). Each reply has a **Play** button that reads it again when no conversation is running, and a **Copy** button. **New conversation** clears the thread and starts a fresh history.

The current conversation is saved in your browser (localStorage), so it is still there after a page refresh. The assistant also still remembers the context unless the backend was restarted in between.

The status pill in the top bar shows **Offline** when the backend can't be reached and **Not configured** when it has no Groq API key; the microphone and text box are disabled until that is fixed. The page follows your system's light or dark mode.

## API

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/health` | | `{"status": "ok", "llm_configured": true}` |
| POST | `/transcribe` | WAV audio (`audio/wav`), up to `MAX_AUDIO_BYTES` | `{"text": "..."}`; `""` if no words were heard |
| POST | `/process` | `{"text": "...", "session_id": "..."}` | `{"reply": "..."}` |
| POST | `/tts` | `{"text": "..."}` | `audio/wav` |
| WebSocket | `/ws` | binary 16 kHz mono PCM16, then the text `EOF` | `PARTIAL:<text>`, `FINAL:<text>`, then `DONE` after `EOF` |

Errors return JSON `{"detail": "..."}`: 422 for invalid input, 413 for audio that is too large, 503 if `GROQ_API_KEY` is not set, and 502 if a Groq call fails.

## Configuration

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | none | Required for transcription and replies. |
| `CHAT_MODEL` | `openai/gpt-oss-20b` | Groq chat model. |
| `STT_MODEL` | `whisper-large-v3-turbo` | Groq transcription model. |
| `SYSTEM_PROMPT` | `You are a voice assistant. Keep replies short.` | Instructions for the assistant. |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Frontend origins allowed to call the API. |
| `MAX_HISTORY_MESSAGES` | `20` | Messages remembered per conversation. |
| `MAX_SESSIONS` | `1000` | Conversations kept in memory; the least recently used is dropped first. |
| `SESSION_TTL_SECONDS` | `3600` | Idle conversations are forgotten after this long. |
| `MAX_TEXT_CHARS` | `2000` | Longest accepted question or text to speak. |
| `MAX_AUDIO_BYTES` | `10485760` | Largest accepted recording (about 5 minutes). |
| `MAX_STREAM_SECONDS` | `300` | Longest live-transcript stream. |
| `LOG_LEVEL` | `INFO` | Server log level. |

See `backend/.env.example` for the full list, including model paths and the Groq timeout.

### Frontend (`frontend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://127.0.0.1:8000` | Backend address. The WebSocket URL is derived from it. |

Turn-taking timings (`SILENCE_MS`, `SPEECH_RMS`, `NO_SPEECH_MS`) and interruption sensitivity (`BARGE_RMS`) are at the top of `frontend/src/hooks/useConversation.ts`.

## Development

Backend tests (from `backend/`, with the venv active):

```
pip install -r requirements-dev.txt
pytest
```

The tests use a fake Groq client, so they need no API key, and run against the real Vosk and Piper models.

Frontend (from `frontend/`):

- `npm run dev`: development server
- `npm run lint`: ESLint
- `npm run build`: type-check and production build
- `npm run preview`: serve the production build

GitHub Actions runs the backend tests and the frontend lint and build on every push to `main` and every pull request.

## Limitations

- Conversation history is kept in server memory, so it is lost when the backend restarts, and it is not shared between several backend processes. Run one backend process, or move `SessionStore` to a shared store such as Redis.
- Interrupting works best with headphones. On loud speakers without good echo cancellation, the assistant's own voice can occasionally be taken as an interruption; raise `BARGE_RMS` if that happens.
- The API has no authentication or rate limiting. Put it behind your own auth or gateway before exposing it to the internet, since every request uses your Groq quota.
