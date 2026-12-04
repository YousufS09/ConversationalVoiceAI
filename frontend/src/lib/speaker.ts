import { synthesize } from "./api";
import { toSpeechText } from "./speechText";

let audioContext: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let currentAbort: AbortController | null = null;
// Incremented on every speak/stop; a running speak() exits when its id is stale.
let runId = 0;

function getAudioContext(): AudioContext {
  if (!audioContext) audioContext = new AudioContext();
  if (audioContext.state === "suspended") void audioContext.resume();
  return audioContext;
}

/** Split into sentences so the first one can play while the rest are synthesized. */
export function splitIntoSentences(text: string): string[] {
  return (text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [])
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** True while a reply is being played or fetched. */
export function isSpeaking(): boolean {
  return currentAbort !== null;
}

/** Stop any playback in progress and cancel a running speak(). */
export function stopSpeaking() {
  runId++;
  currentAbort?.abort();
  currentAbort = null;
  if (currentSource) {
    try {
      currentSource.stop();
    } catch {
      // already stopped
    }
    currentSource = null;
  }
}

/**
 * Speak text sentence by sentence. The next sentence is fetched while the
 * current one plays. Calling speak() or stopSpeaking() cancels this run.
 * Resolves when playback finishes or is cancelled; rejects if synthesis fails.
 */
export async function speak(
  text: string,
  onStatus: (status: "speaking" | "done") => void = () => {}
): Promise<void> {
  stopSpeaking();
  const id = runId;
  const abort = new AbortController();
  currentAbort = abort;

  const sentences = splitIntoSentences(toSpeechText(text)); // no "**" read aloud
  if (sentences.length === 0) {
    onStatus("done");
    return;
  }

  onStatus("speaking");

  const prefetch = (sentence: string) => {
    const p = synthesize(sentence, abort.signal);
    p.catch(() => {}); // handled when awaited; avoids unhandled-rejection noise
    return p;
  };

  let pending = prefetch(sentences[0]);

  try {
    for (let i = 0; i < sentences.length; i++) {
      const clip = pending;
      if (i + 1 < sentences.length) pending = prefetch(sentences[i + 1]);

      const data = await clip;
      if (id !== runId) return;

      const ctx = getAudioContext();
      const buffer = await ctx.decodeAudioData(data);
      if (id !== runId) return;

      await new Promise<void>((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => resolve();
        currentSource = source;
        source.start(0);
      });
    }
  } catch (error) {
    if (id !== runId) return; // cancelled: the abort is expected, not a failure
    throw error;
  }

  if (id === runId) {
    currentSource = null;
    currentAbort = null;
    onStatus("done");
  }
}
