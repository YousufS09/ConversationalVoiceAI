from types import SimpleNamespace

import sessions as sessions_module
from groq_service import GroqService, has_words
from sessions import SessionStore


# ---------------- SessionStore ----------------

def test_history_is_capped_per_session():
    store = SessionStore(max_sessions=10, max_messages=3, ttl_seconds=60)
    for i in range(5):
        store.append("s", {"content": str(i)})
    assert [m["content"] for m in store.history("s")] == ["2", "3", "4"]


def test_least_recently_used_session_is_evicted():
    store = SessionStore(max_sessions=2, max_messages=10, ttl_seconds=60)
    store.append("a", {"content": "a"})
    store.append("b", {"content": "b"})
    store.append("a", {"content": "a2"})  # "a" is now the most recent
    store.append("c", {"content": "c"})  # evicts "b"
    assert store.history("b") == []
    assert len(store.history("a")) == 2
    assert len(store) == 2


def test_idle_sessions_expire(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(sessions_module.time, "monotonic", lambda: now[0])
    store = SessionStore(max_sessions=10, max_messages=10, ttl_seconds=60)
    store.append("old", {"content": "x"})
    now[0] += 61
    assert store.history("old") == []
    assert len(store) == 0


def test_history_returns_a_copy():
    store = SessionStore(max_sessions=10, max_messages=10, ttl_seconds=60)
    store.append("s", {"content": "x"})
    store.history("s").append({"content": "injected"})
    assert len(store.history("s")) == 1


# ---------------- GroqService ----------------

def test_has_words():
    assert has_words("Hello.")
    assert has_words("42")
    assert not has_words(".")
    assert not has_words(" ... ")
    assert not has_words("")


def _service_returning_transcript(text):
    service = GroqService(api_key="test", chat_model="m", stt_model="s", system_prompt="p", timeout_seconds=1)
    fake_transcriptions = SimpleNamespace(create=lambda **_: SimpleNamespace(text=text))
    service._client = SimpleNamespace(audio=SimpleNamespace(transcriptions=fake_transcriptions))
    return service


def test_transcribe_drops_punctuation_only_results():
    assert _service_returning_transcript(" .").transcribe(b"wav") == ""
    assert _service_returning_transcript(" What time is it?").transcribe(b"wav") == "What time is it?"


def test_chat_sends_system_prompt_first():
    service = GroqService(api_key="test", chat_model="m", stt_model="s", system_prompt="Be brief.", timeout_seconds=1)
    seen = {}

    def create(**kwargs):
        seen.update(kwargs)
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=" Hi! "))])

    service._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    assert service.chat([{"role": "user", "content": "hello"}]) == "Hi!"
    assert seen["messages"][0] == {"role": "system", "content": "Be brief."}
    assert seen["model"] == "m"
