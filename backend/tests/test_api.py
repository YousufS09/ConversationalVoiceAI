import array
import io
import wave

from config import Settings

settings = Settings.from_env()


def test_health_reports_ok(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


# ---------------- /process ----------------

def test_process_returns_reply_and_keeps_history_per_session(client, fake_groq):
    assert client.post("/process", json={"text": "My name is Sam", "session_id": "a"}).json() == {"reply": "reply 1"}
    client.post("/process", json={"text": "What is my name?", "session_id": "a"})
    client.post("/process", json={"text": "Hi", "session_id": "b"})

    second_call_for_a = fake_groq.chat_calls[1]
    assert [m["content"] for m in second_call_for_a] == ["My name is Sam", "reply 1", "What is my name?"]

    call_for_b = fake_groq.chat_calls[2]
    assert [m["content"] for m in call_for_b] == ["Hi"], "sessions must not share history"


def test_process_does_not_store_a_turn_that_failed(client, fake_groq):
    fake_groq.fail = True
    assert client.post("/process", json={"text": "lost question", "session_id": "c"}).status_code == 502

    fake_groq.fail = False
    client.post("/process", json={"text": "next question", "session_id": "c"})
    assert [m["content"] for m in fake_groq.chat_calls[-1]] == ["next question"]


def test_process_without_api_key_returns_503(client):
    client.app.state.groq = None
    res = client.post("/process", json={"text": "hello"})
    assert res.status_code == 503


def test_process_rejects_bad_input(client, fake_groq):
    assert client.post("/process", json={"text": ""}).status_code == 422
    assert client.post("/process", json={"text": "   "}).status_code == 422
    assert client.post("/process", json={"text": "x" * (settings.max_text_chars + 1)}).status_code == 422
    assert client.post("/process", json={"text": "hi", "session_id": "../etc"}).status_code == 422
    assert fake_groq.chat_calls == []


# ---------------- /transcribe ----------------

def test_transcribe_returns_text(client, fake_groq):
    res = client.post("/transcribe", content=b"RIFF-fake-wav", headers={"Content-Type": "audio/wav"})
    assert res.json() == {"text": "hello there"}
    assert fake_groq.transcribe_calls == [b"RIFF-fake-wav"]


def test_transcribe_empty_body_skips_the_api(client, fake_groq):
    assert client.post("/transcribe", content=b"").json() == {"text": ""}
    assert fake_groq.transcribe_calls == []


def test_transcribe_rejects_oversized_audio(client, fake_groq):
    res = client.post("/transcribe", content=b"0" * (settings.max_audio_bytes + 1))
    assert res.status_code == 413
    assert fake_groq.transcribe_calls == []


def test_transcribe_upstream_failure_returns_502(client, fake_groq):
    fake_groq.fail = True
    assert client.post("/transcribe", content=b"RIFF").status_code == 502


# ---------------- /tts ----------------

def test_tts_returns_wav_audio(client):
    res = client.post("/tts", json={"text": "Hello there."})
    assert res.status_code == 200
    assert res.headers["content-type"] == "audio/wav"
    with wave.open(io.BytesIO(res.content)) as wav:
        assert wav.getnframes() > 0


def test_tts_rejects_empty_text(client):
    assert client.post("/tts", json={"text": ""}).status_code == 422


# ---------------- /ws ----------------

def _speech_pcm16k(client, text: str) -> bytes:
    """Synthesize speech with Piper and convert it to 16 kHz mono PCM16."""
    wav_bytes = client.post("/tts", json={"text": text}).content
    with wave.open(io.BytesIO(wav_bytes)) as wav:
        rate = wav.getframerate()
        samples = array.array("h", wav.readframes(wav.getnframes()))
    step = rate / 16000
    return array.array("h", (samples[int(i * step)] for i in range(int(len(samples) / step)))).tobytes()


def _stream(client, pcm: bytes) -> list[str]:
    with client.websocket_connect("/ws") as ws:
        for i in range(0, len(pcm), 4096):
            ws.send_bytes(pcm[i : i + 4096])
        ws.send_text("EOF")
        messages = []
        while True:
            msg = ws.receive_text()
            messages.append(msg)
            if msg == "DONE":
                return messages


def test_ws_transcribes_speech_and_flushes_on_eof(client):
    messages = _stream(client, _speech_pcm16k(client, "Please open the calendar."))
    final_text = " ".join(m[len("FINAL:"):] for m in messages if m.startswith("FINAL:"))
    assert "calendar" in final_text
    assert messages[-1] == "DONE"


def test_ws_returns_no_words_for_silence(client):
    messages = _stream(client, bytes(32000))  # one second of silence
    assert messages == ["DONE"]
