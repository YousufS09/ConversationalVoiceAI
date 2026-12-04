import { API_URL } from "../config";

const TIMEOUT_MS = {
  health: 5_000,
  transcribe: 30_000,
  reply: 45_000,
  speech: 20_000,
};

/** A request to the backend failed; `message` is safe to show the user. */
export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new ApiError("The server took too long to respond.");
    }
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Couldn't reach the assistant server.");
  }

  if (!res.ok) {
    // FastAPI errors look like {"detail": "..."}; fall back to the status text.
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      // not JSON
    }
    throw new ApiError(detail || `Request failed (${res.status}).`, res.status);
  }
  return res;
}

export type ServerHealth = { online: boolean; configured: boolean };

/** Is the backend reachable, and does it have a Groq API key? Never throws. */
export async function checkHealth(): Promise<ServerHealth> {
  try {
    const res = await request("/health", { method: "GET" }, TIMEOUT_MS.health);
    const data: { llm_configured?: unknown } = await res.json();
    return { online: true, configured: data.llm_configured === true };
  } catch {
    return { online: false, configured: false };
  }
}

/** Transcribe a WAV recording. Returns "" when no words were heard. */
export async function transcribe(wav: Blob): Promise<string> {
  const res = await request(
    "/transcribe",
    { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav },
    TIMEOUT_MS.transcribe
  );
  const data: { text?: unknown } = await res.json();
  return typeof data.text === "string" ? data.text.trim() : "";
}

/** Ask the assistant; history is kept on the server per session. */
export async function ask(text: string, sessionId: string): Promise<string> {
  const res = await request(
    "/process",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, session_id: sessionId }),
    },
    TIMEOUT_MS.reply
  );
  const data: { reply?: unknown } = await res.json();
  return typeof data.reply === "string" ? data.reply.trim() : "";
}

/** Synthesize one piece of text as WAV audio. */
export async function synthesize(text: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await request(
    "/tts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    },
    TIMEOUT_MS.speech
  );
  return res.arrayBuffer();
}
