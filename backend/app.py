from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel
from dotenv import load_dotenv
from vosk import Model, KaldiRecognizer
from groq import Groq

import os
import json
import subprocess
import uuid
from collections import defaultdict

# ---------------- LOAD ENV ----------------
load_dotenv()

GROQ_API_KEY = os.getenv("GROQ_API_KEY")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

client = Groq(api_key=GROQ_API_KEY) if GROQ_API_KEY else None

model = Model("model")
conversation_store = defaultdict(list)

# ---------------- REQUEST ----------------
class RequestBody(BaseModel):
    text: str


# ===================== LLM =====================
@app.post("/process")
def process(data: RequestBody):
    user_text = data.text.strip()

    if not client:
        return {"reply": "Groq API missing"}

    if not user_text:
        return {"reply": "No speech detected"}

    history = conversation_store["default"]
    history.append({"role": "user", "content": user_text})

    SYSTEM_PROMPT = {
        "role": "system",
        "content": "You are a voice assistant. Keep replies short."
    }

    response = client.chat.completions.create(
        model="llama-3.1-8b-instant",
        messages=[SYSTEM_PROMPT, *history]
    )

    reply = response.choices[0].message.content #Extracts the actual text content from the response
    history.append({"role": "assistant", "content": reply})

    return {"reply": reply}


# ===================== 🔥 FIXED PIPER TTS =====================

PIPER_PATH = "piper"

MODEL_PATH = os.path.abspath("models/en_US-amy-medium.onnx")

def text_to_speech(text: str):
    try:
        output_file = f"tts_{uuid.uuid4().hex}.wav" 

        command = [
            PIPER_PATH,
            "--model", MODEL_PATH,
            "--output_file", output_file 
        ]

        print("PIPER CMD:", command)

        process = subprocess.run(
            command,
            input=text,
            text=True,
            capture_output=True #Captures both stdout and stderr from the Piper process, allowing us to print them for debugging purposes.
        )

        print("PIPER STDERR:", process.stderr)

        if process.returncode != 0:
            raise Exception("Piper failed") #Python raises an exception if the subprocess returns a non-zero exit code, indicating that the Piper command failed to execute successfully.

        if not os.path.exists(output_file):#
            raise Exception("Audio file not created")

        with open(output_file, "rb") as f:
            audio_bytes = f.read()

        os.remove(output_file)

        return audio_bytes

    except Exception as e:
        print("TTS ERROR:", repr(e))
        raise


# ===================== TTS ENDPOINT =====================
@app.post("/tts")
def tts_endpoint(data: RequestBody):
    try:
        audio_bytes = text_to_speech(data.text)

        return Response(
            content=audio_bytes,
            media_type="audio/wav",
            headers={"Access-Control-Allow-Origin": "http://localhost:5173"}
        )

    except Exception as e:
        return Response(
            content=str(e),
            status_code=500,
            media_type="text/plain"
        )
# ===================== STT WEBSOCKET =====================
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()

    recognizer = KaldiRecognizer(model, 16000)

    try:
        while True:
            audio_chunk = await websocket.receive_bytes()

            if recognizer.AcceptWaveform(audio_chunk):
                result = json.loads(recognizer.Result())
                text = result.get("text", "")

                if text:
                    await websocket.send_text("FINAL:" + text) 

            else:
                partial = json.loads(recognizer.PartialResult())
                text = partial.get("partial", "")

                if text:
                    await websocket.send_text("PARTIAL:" + text)

    except Exception as e: 
        print("WS ERROR:", repr(e)) 