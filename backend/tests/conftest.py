import os

# Tests must never call the real Groq API: start with no key, then inject a fake.
os.environ["GROQ_API_KEY"] = ""

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import app  # noqa: E402
from groq_service import UpstreamError  # noqa: E402


class FakeGroq:
    """Stands in for GroqService; records what it was asked."""

    def __init__(self) -> None:
        self.chat_calls: list[list[dict]] = []
        self.transcribe_calls: list[bytes] = []
        self.fail = False
        self.transcript = "hello there"

    def chat(self, history: list[dict]) -> str:
        if self.fail:
            raise UpstreamError("boom")
        self.chat_calls.append(history)
        return f"reply {len(self.chat_calls)}"

    def transcribe(self, wav_bytes: bytes) -> str:
        if self.fail:
            raise UpstreamError("boom")
        self.transcribe_calls.append(wav_bytes)
        return self.transcript


@pytest.fixture(scope="session")
def client():
    # Loading the speech models takes a few seconds; do it once per test run.
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def fake_groq(client):
    fake = FakeGroq()
    client.app.state.groq = fake
    yield fake
    client.app.state.groq = None
