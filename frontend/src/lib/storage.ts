import type { Message } from "../components/MessageList";

// Keeps the current conversation in this browser so a page refresh doesn't lose it.
// Bump the key's version if the stored shape changes; old data is then ignored.
const STORAGE_KEY = "conversational-voice-ai.conversation.v1";
const MAX_STORED_MESSAGES = 200; // keeps storage small; the oldest are dropped

export type SavedConversation = {
  sessionId: string;
  messages: Message[];
};

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/; // same rule the backend enforces

function isMessage(value: unknown): value is Message {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    Number.isInteger(m.id) &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.text === "string"
  );
}

/** The saved conversation, or null if there is none or it can't be read. */
export function loadConversation(): SavedConversation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const { sessionId, messages } = data as Record<string, unknown>;
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) return null;
    if (!Array.isArray(messages)) return null;
    return { sessionId, messages: messages.filter(isMessage) };
  } catch {
    return null; // storage disabled or corrupt data: start fresh
  }
}

/** Save the conversation. Failures (private mode, full storage) are ignored. */
export function saveConversation(conversation: SavedConversation) {
  try {
    const messages = conversation.messages.slice(-MAX_STORED_MESSAGES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...conversation, messages }));
  } catch (error) {
    console.warn("Couldn't save the conversation in this browser:", error);
  }
}
