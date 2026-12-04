import { useState, type FormEvent, type Ref } from "react";
import type { Phase } from "../hooks/useConversation";
import { MicIcon, SendIcon, StopIcon } from "./Icons";

const HINT: Record<Phase, string> = {
  idle: "Tap to start talking",
  listening: "Listening. Pause when you're done.",
  thinking: "Working on a reply",
  speaking: "Replying. Start talking to interrupt.",
};

type Props = {
  phase: Phase;
  notice: string | null;
  /** A voice conversation is running (typing is paused meanwhile). */
  voiceActive: boolean;
  /** The server can't answer right now; voice and typing are disabled. */
  unavailable: boolean;
  orbRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
  onSend: (text: string) => void;
};

function VoiceDock({ phase, notice, voiceActive, unavailable, orbRef, onToggle, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const active = phase !== "idle";
  const canType = !unavailable && !voiceActive && phase === "idle";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !canType) return;
    onSend(text);
    setDraft("");
  };

  return (
    <footer className="dock">
      <button
        ref={orbRef}
        className={`orb orb-${phase}`}
        onClick={onToggle}
        disabled={unavailable && !active}
        aria-label={active ? "End conversation" : "Start conversation"}
        aria-pressed={active}
      >
        <span className="orb-ring" aria-hidden="true" />
        <span className="orb-core">{active ? <StopIcon /> : <MicIcon />}</span>
      </button>

      <p className={notice ? "dock-hint dock-notice" : "dock-hint"} role={notice ? "alert" : undefined}>
        {notice ?? HINT[phase]}
      </p>

      <form className="composer" onSubmit={submit}>
        <input
          className="composer-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={voiceActive ? "Typing is paused while you talk" : "Or type a question"}
          aria-label="Type a question"
          maxLength={2000}
          disabled={unavailable || voiceActive}
          autoComplete="off"
        />
        <button
          className="composer-send"
          type="submit"
          disabled={!canType || !draft.trim()}
          aria-label="Send"
        >
          <SendIcon />
        </button>
      </form>
    </footer>
  );
}

export default VoiceDock;
