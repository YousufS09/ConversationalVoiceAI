# ConversationalVoiceAI


A voice-based assistant. You speak into the browser, the speech is transcribed locally, a Groq-hosted LLM writes a short reply, and the reply is read aloud with a local text-to-speech voice.

## How it works

1. **Speech-to-text (local):** the browser streams 16 kHz PCM audio over a WebSocket (`/ws`) to the backend, which transcribes it with [Vosk](https://alphacephei.com/vosk/).
2. **Reply (cloud):** the final transcript is sent to `/process`, which calls the Groq chat API.
3. **Text-to-speech (local):** the reply is sent to `/tts`, which runs the [Piper](https://github.com/rhasspy/piper) CLI and returns a WAV file. The browser plays it sentence by sentence.

## Project layout

```
backend/
  app.py              FastAPI server: /process, /tts, /ws
  requirements.txt    Python dependencies
  model/              Vosk English model (speech-to-text)
  models/             Piper voice en_US-amy-medium (text-to-speech)
  .env                API keys (not committed; see below)
frontend/
  src/                React + TypeScript UI (Vite)
    hooks/useRecorder.ts       microphone capture and WebSocket streaming
    components/VoiceRecorder.tsx  mic button and speech playback
```

## Prerequisites

- Python 3.11
- Node.js 24 (npm included)
- Piper CLI on your `PATH` (`piper --help` must work)
- A Groq API key from https://console.groq.com

## Setup

### 1. API keys

Create `backend/.env`:

```
GROQ_API_KEY=your_groq_key_here
```

`ELEVENLABS_API_KEY` is not used by the code and can be omitted. Never commit `.env`; it is listed in `.gitignore`.

### 2. Backend

Run these from the project root:

```
cd backend
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --port 8000
```

The server must be started from `backend/`, because the code loads `model/` and `models/` with relative paths.

### 3. Frontend

In a second terminal, from the project root:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Running it

1. Click the microphone button and allow microphone access.
2. Speak, then click the button again to stop.
3. The transcript appears under **Live Transcript** and the reply under **Assistant Response**.
4. Click **Speak Response** to hear the reply.

## API endpoints

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/process` | `{"text": "..."}` | `{"reply": "..."}` |
| POST | `/tts` | `{"text": "..."}` | `audio/wav` |
| WebSocket | `/ws` | binary 16 kHz mono PCM16 | `PARTIAL:<text>` and `FINAL:<text>` messages |

## Configuration

| Setting | Where | Notes |
|---|---|---|
| `GROQ_API_KEY` | `backend/.env` | Required for replies. Without it, `/process` returns `"Groq API missing"`. |
| LLM model | `backend/app.py`, `/process` | Currently `openai/gpt-oss-20b`. The earlier `llama-3.1-8b-instant` is no longer available. |
| Backend URL | `frontend/src/hooks/useRecorder.ts`, `frontend/src/components/VoiceRecorder.tsx` | Hard-coded to `127.0.0.1:8000`. |
| CORS origin | `backend/app.py` | Only `http://localhost:5173` is allowed. Opening the frontend at `127.0.0.1:5173` will fail. |

## Known limitations

- The backend is not pinned except for `vosk==0.3.45`; other versions in `requirements.txt` are unpinned.
- The browser microphone and audio playback path has not been verified end to end in an automated test.
- `ConversationHistory.tsx` is unused.
- Conversation history on the backend is shared by all clients and never cleared.
- The frontend lint and build pass, but the backend has no tests.

## Scripts

Frontend (run from `frontend/`):

- `npm run dev`: development server
- `npm run build`: type-check and production build
- `npm run lint`: ESLint
- `npm run preview`: serve the production build
