"""In-memory conversation history, bounded in size and age."""

from __future__ import annotations

import threading
import time
from collections import OrderedDict, deque
from dataclasses import dataclass, field


@dataclass
class _Session:
    messages: deque
    last_used: float = field(default_factory=time.monotonic)


class SessionStore:
    """Per-session chat history.

    Each session keeps at most ``max_messages`` messages. At most ``max_sessions``
    sessions are kept; the least recently used is evicted first, and sessions idle
    for longer than ``ttl_seconds`` are dropped. Safe to use from several threads.
    """

    def __init__(self, max_sessions: int, max_messages: int, ttl_seconds: int) -> None:
        self._max_sessions = max_sessions
        self._max_messages = max_messages
        self._ttl = ttl_seconds
        self._sessions: OrderedDict[str, _Session] = OrderedDict()
        self._lock = threading.Lock()

    def history(self, session_id: str) -> list[dict]:
        """Return a copy of the session's messages (empty for a new session)."""
        with self._lock:
            self._expire()
            session = self._sessions.get(session_id)
            return list(session.messages) if session else []

    def append(self, session_id: str, *messages: dict) -> None:
        with self._lock:
            self._expire()
            session = self._sessions.get(session_id)
            if session is None:
                session = _Session(messages=deque(maxlen=self._max_messages))
                self._sessions[session_id] = session
            session.messages.extend(messages)
            session.last_used = time.monotonic()
            self._sessions.move_to_end(session_id)
            while len(self._sessions) > self._max_sessions:
                self._sessions.popitem(last=False)

    def __len__(self) -> int:
        with self._lock:
            return len(self._sessions)

    def _expire(self) -> None:
        cutoff = time.monotonic() - self._ttl
        # Oldest sessions are at the front; stop at the first one still fresh.
        while self._sessions:
            oldest_id, oldest = next(iter(self._sessions.items()))
            if oldest.last_used >= cutoff:
                break
            del self._sessions[oldest_id]
