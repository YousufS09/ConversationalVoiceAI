import { useEffect, useRef, useState } from "react";
import { WS_URL } from "../config";
import { ApiError, ask, transcribe } from "../lib/api";
import { SAMPLE_RATE, downsample, encodeWav, rms, toPcm16 } from "../lib/audio";
import { playMicClose, playMicOpen } from "../lib/earcons";
// no-inline: emit a real file; some browsers and CSPs block data: URL worklets.
import micProcessorUrl from "../lib/mic-processor.js?url&no-inline";
import { speak, stopSpeaking } from "../lib/speaker";
import { toSpeechText } from "../lib/speechText";
import { hasWords, isInterruption, isRealSpeech, wordsOf } from "../lib/speechGate";

// Turn-taking (tune these if the mic stops too early or too late)
const SPEECH_RMS = 0.015; // input level counted as speech
const MIN_SPEECH_MS = 250; // speech must last this long to count
const SILENCE_MS = 1200; // silence after speech that ends your turn
const NO_SPEECH_MS = 8000; // no speech for this long pauses the conversation
const MAX_TURN_MS = 60_000; // one question can't run longer than this
const FLUSH_TIMEOUT_MS = 3000; // wait this long for the last live words

// Interrupting the assistant (barge-in)
const BARGE_RMS = 0.03; // louder than SPEECH_RMS so leftover echo doesn't count
const BARGE_RECENT_MS = 1500; // the words must come with loud input this recent
const PREROLL_SAMPLES = SAMPLE_RATE * 3; // audio kept from before the interruption

const NOISE_NOTICE =
  "Conversation paused: only background noise was heard. Move somewhere quieter or closer to the mic, then tap it to continue.";

export type Phase = "idle" | "listening" | "thinking" | "speaking";

export type ConversationCallbacks = {
  /** Live (partial) transcript while you speak; "" clears it. */
  onLiveText: (text: string) => void;
  /** Your finished question. */
  onUserMessage: (text: string) => void;
  /** The assistant's reply. */
  onAssistantMessage: (text: string) => void;
  /** Mic input level 0..1 while listening (for the visualizer). */
  onLevel: (level: number) => void;
  /** Something the user should know, or null to clear. */
  onNotice: (message: string | null) => void;
};

type ListenOptions = {
  /** Play the "mic open" cue. Off when quietly re-listening after noise. */
  cue?: boolean;
  /** Listen while the assistant speaks, for an interruption of this reply. */
  bargeOn?: string;
};

const clock = () => performance.now();

function describeError(error: unknown, retry: string): string {
  if (error instanceof ApiError && error.status === null) {
    return `${error.message} Check that the backend is running, then ${retry}.`;
  }
  if (error instanceof ApiError) return `${error.message} ${capitalize(retry)}.`;
  return `Something went wrong. ${capitalize(retry)}.`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const VOICE_RETRY = "tap the microphone to try again";
const TEXT_RETRY = "send your message again";

/** Drop the oldest chunks so at most `maxSamples` remain. */
function trimToLast(chunks: Int16Array[], maxSamples: number) {
  let total = chunks.reduce((n, c) => n + c.length, 0);
  while (chunks.length > 1 && total - chunks[0].length >= maxSamples) {
    total -= chunks[0].length;
    chunks.shift();
  }
}

/**
 * Hands-free conversation: start() opens the mic, each turn ends on silence,
 * the reply is spoken, then the mic reopens. Speaking over the reply stops it
 * and starts your next question. end() stops everything. sendText() asks a
 * typed question outside the voice loop.
 */
export function useConversation(cb: ConversationCallbacks, initialSessionId?: string) {
  const [phase, setPhase] = useState<Phase>("idle");
  // Reusing a saved id keeps the server-side history after a page refresh.
  const [sessionId, setSessionId] = useState(() => initialSessionId ?? crypto.randomUUID());
  const [voiceActive, setVoiceActive] = useState(false);

  const activeRef = useRef(false);
  const listenIdRef = useRef(0); // bumped per mic session; stale awaits bail out
  const bargedRef = useRef(false); // the user interrupted the current reply
  const micOpenRef = useRef(false); // the mic is taking a question (not just watching)
  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const liveTextRef = useRef("");
  const lastPartialRef = useRef(""); // in case the flush times out before FINAL
  const noiseSinceRef = useRef(0); // when back-to-back noise-only turns began
  const doneResolverRef = useRef<(() => void) | null>(null);

  // Release the mic and stop audio if the page unmounts mid-conversation.
  useEffect(() => {
    return () => {
      activeRef.current = false; // makes any in-flight listen() bail out
      stopSpeaking();
      workletRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioContextRef.current?.close();
      socketRef.current?.close();
    };
  }, []);

  function releaseMic() {
    micOpenRef.current = false;
    if (workletRef.current) {
      workletRef.current.port.onmessage = null;
      workletRef.current.disconnect();
      workletRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    cb.onLevel(0);
  }

  /** Close the mic and the live recognizer without a turn ending. */
  function closeMicSession() {
    listenIdRef.current++;
    releaseMic();
    socketRef.current?.close();
    socketRef.current = null;
    chunksRef.current = [];
  }

  function end(notice: string | null = null) {
    const wasListening = micOpenRef.current;
    activeRef.current = false;
    stopSpeaking();
    closeMicSession();
    if (wasListening) playMicClose();
    cb.onLiveText("");
    cb.onNotice(notice);
    setPhase("idle");
    setVoiceActive(false);
  }

  async function listen({ cue = true, bargeOn }: ListenOptions = {}) {
    if (!activeRef.current) return;
    const id = ++listenIdRef.current;
    const stale = () => !activeRef.current || id !== listenIdRef.current;

    liveTextRef.current = "";
    lastPartialRef.current = "";
    chunksRef.current = [];
    if (!bargeOn) cb.onLiveText("");
    if (cue) playMicOpen();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      if (bargeOn) return; // interrupting is optional; the reply keeps playing
      console.error("Microphone error:", error);
      end("Microphone access is blocked. Allow it in your browser's site settings, then try again.");
      return;
    }
    if (stale()) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const audioContext = new AudioContext();
    try {
      await audioContext.audioWorklet.addModule(micProcessorUrl);
    } catch (error) {
      stream.getTracks().forEach((t) => t.stop());
      void audioContext.close();
      if (bargeOn || stale()) return;
      console.error("Audio worklet failed to load:", error);
      end("This browser can't record audio here. Use a current version of Chrome, Edge, Firefox, or Safari.");
      return;
    }
    if (stale()) {
      stream.getTracks().forEach((t) => t.stop());
      void audioContext.close();
      return;
    }

    streamRef.current = stream;
    audioContextRef.current = audioContext;
    const source = audioContext.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(audioContext, "mic-processor");
    workletRef.current = worklet;

    const socket = new WebSocket(WS_URL);
    socket.binaryType = "arraybuffer";
    socketRef.current = socket;

    // In barge mode the mic only watches for an interruption of `bargeOn`.
    let barging = bargeOn !== undefined;
    const replyWords = new Set(wordsOf(toSpeechText(bargeOn ?? "")));

    let startedAt = 0; // set on the first audio frame
    let speechStart = 0;
    let lastVoice = 0;
    let lastLoud = 0;
    let heardSpeech = false;
    let turnEnded = false;

    const heardText = () => `${liveTextRef.current} ${lastPartialRef.current}`.trim();

    /** The user spoke over the reply: stop it and treat this as their next turn. */
    const interrupt = () => {
      barging = false;
      bargedRef.current = true;
      micOpenRef.current = true;
      stopSpeaking();
      const now = clock();
      startedAt = now;
      speechStart = now;
      lastVoice = now;
      heardSpeech = true;
      cb.onLiveText(heardText());
      setPhase("listening");
    };

    socket.onmessage = (event: MessageEvent) => {
      if (stale()) return;
      const msg = String(event.data);
      if (msg === "DONE") {
        doneResolverRef.current?.();
        doneResolverRef.current = null;
        return;
      }
      if (msg.startsWith("PARTIAL:")) {
        lastPartialRef.current = msg.slice("PARTIAL:".length).trim();
      } else if (msg.startsWith("FINAL:")) {
        const text = msg.slice("FINAL:".length).trim();
        liveTextRef.current = (liveTextRef.current + " " + text).trim();
        lastPartialRef.current = "";
      } else {
        return;
      }

      if (barging) {
        const recentlyLoud = clock() - lastLoud < BARGE_RECENT_MS;
        if (recentlyLoud && isInterruption(heardText(), replyWords)) interrupt();
        return;
      }
      cb.onLiveText(heardText());
    };

    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (turnEnded || stale()) return;
      const input = event.data;
      const now = clock();
      const level = rms(input);

      const pcm = toPcm16(downsample(input, audioContext.sampleRate, SAMPLE_RATE));
      if (socket.readyState === WebSocket.OPEN) socket.send(pcm);
      chunksRef.current.push(pcm); // full audio, sent to Whisper at end of turn

      if (barging) {
        // Keep only a short pre-roll so the start of an interruption isn't lost.
        if (level > BARGE_RMS) lastLoud = now;
        trimToLast(chunksRef.current, PREROLL_SAMPLES);
        return;
      }

      // ---- level + silence detection ----
      if (!startedAt) startedAt = now;
      cb.onLevel(Math.min(1, level * 8));

      if (level > SPEECH_RMS) {
        if (!speechStart) speechStart = now;
        lastVoice = now;
        if (now - speechStart >= MIN_SPEECH_MS) heardSpeech = true;
      } else if (!heardSpeech) {
        speechStart = 0; // a short blip was not speech
      }

      const turnTooLong = now - startedAt > MAX_TURN_MS;
      if ((heardSpeech && now - lastVoice > SILENCE_MS) || turnTooLong) {
        turnEnded = true;
        void finishTurn();
        return;
      }
      if (!heardSpeech && now - startedAt > NO_SPEECH_MS) {
        turnEnded = true;
        end("Conversation paused after 8 seconds of silence. Tap the microphone to continue.");
        return;
      }
      // Loud, steady noise (a fan, traffic) never leaves a pause to end the turn.
      // If 8 s of "sound" produced no recognizable words, it isn't speech.
      if (heardSpeech && now - startedAt > NO_SPEECH_MS && !isRealSpeech(heardText())) {
        turnEnded = true;
        end(NOISE_NOTICE);
      }
    };

    source.connect(worklet);
    worklet.connect(audioContext.destination); // outputs silence; keeps the node running

    if (!bargeOn) {
      micOpenRef.current = true;
      setPhase("listening");
    }
  }

  /** Ask the live recognizer to finalize its last words, then close it. */
  async function flushLiveTranscript(socket: WebSocket | null) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      const done = new Promise<void>((resolve) => {
        doneResolverRef.current = resolve;
      });
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS));
      socket.send("EOF");
      await Promise.race([done, timeout]);
    }
    socket?.close();
  }

  async function finishTurn() {
    setPhase("thinking");
    bargedRef.current = false;

    releaseMic();
    const socket = socketRef.current;
    socketRef.current = null;
    const chunks = chunksRef.current;
    chunksRef.current = [];

    try {
      await flushLiveTranscript(socket);
      if (!activeRef.current) return;

      const voskText = (liveTextRef.current || lastPartialRef.current).trim();
      if (!isRealSpeech(voskText)) {
        cb.onLiveText("");
        if (!noiseSinceRef.current) noiseSinceRef.current = clock();
        if (clock() - noiseSinceRef.current > NO_SPEECH_MS) {
          end(NOISE_NOTICE);
          return;
        }
        void listen({ cue: false }); // just noise; keep listening without replying
        return;
      }
      noiseSinceRef.current = 0;
      playMicClose();

      // Whisper on the full turn is the accurate transcript; Vosk is the fallback.
      let text = "";
      try {
        text = await transcribe(encodeWav(chunks, SAMPLE_RATE));
      } catch (error) {
        console.error("Transcription failed, using the live transcript:", error);
      }
      if (!hasWords(text)) text = voskText;
      if (!activeRef.current) return;
      cb.onLiveText("");
      cb.onUserMessage(text);

      const reply = (await ask(text, sessionId)) || "I don't have an answer for that.";
      if (!activeRef.current) return;
      cb.onAssistantMessage(reply);

      try {
        await speak(reply, (status) => {
          if (status !== "speaking" || !activeRef.current) return;
          setPhase("speaking");
          void listen({ cue: false, bargeOn: reply }); // watch for an interruption
        });
      } catch (error) {
        console.error("Speech playback failed:", error);
        cb.onNotice("The reply couldn't be played aloud. It's shown above.");
      }

      // Interrupted: that mic session is already the next turn.
      if (bargedRef.current || !activeRef.current) return;
      // Reply finished: replace the watcher with a fresh mic for the next question.
      closeMicSession();
      void listen();
    } catch (error) {
      console.error("Turn failed:", error);
      end(describeError(error, VOICE_RETRY));
    }
  }

  function start() {
    if (activeRef.current) return;
    activeRef.current = true;
    bargedRef.current = false;
    noiseSinceRef.current = 0;
    stopSpeaking();
    cb.onNotice(null);
    setVoiceActive(true);
    setPhase("listening"); // show it immediately, before the mic prompt resolves
    void listen();
  }

  /** Ask a typed question. The reply is shown, not spoken. */
  async function sendText(input: string) {
    const text = input.trim();
    if (!text || activeRef.current) return;
    stopSpeaking();
    cb.onNotice(null);
    cb.onUserMessage(text);
    setPhase("thinking");
    try {
      const reply = await ask(text, sessionId);
      cb.onAssistantMessage(reply || "I don't have an answer for that.");
    } catch (error) {
      console.error("Typed question failed:", error);
      cb.onNotice(describeError(error, TEXT_RETRY));
    } finally {
      if (!activeRef.current) setPhase("idle");
    }
  }

  /** End the conversation and start a fresh history on the server. */
  function reset() {
    end();
    setSessionId(crypto.randomUUID());
  }

  return {
    sessionId,
    phase,
    /** Something is happening: a voice conversation or a typed question. */
    isActive: phase !== "idle",
    voiceActive,
    start,
    end: () => end(),
    sendText,
    reset,
  };
}
