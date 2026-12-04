import type { Phase } from "../hooks/useConversation";
import type { ServerStatus } from "../hooks/useServerStatus";
import { WaveMark } from "./Icons";

const STATUS_TEXT: Record<Phase, string> = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

const SERVER_TEXT: Partial<Record<ServerStatus, string>> = {
  checking: "Connecting",
  offline: "Offline",
  unconfigured: "Not configured",
};

type Props = {
  phase: Phase;
  server: ServerStatus;
  canReset: boolean;
  onReset: () => void;
};

function TopBar({ phase, server, canReset, onReset }: Props) {
  // A server problem matters more than the conversation phase when idle.
  const serverText = phase === "idle" ? SERVER_TEXT[server] : undefined;
  const pillClass = serverText ? `status-server-${server}` : `status-${phase}`;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">
          <WaveMark />
        </span>
        <span className="brand-name">Conversational Voice AI</span>
      </div>

      <div className="topbar-actions">
        <span className={`status-pill ${pillClass}`} role="status" aria-live="polite">
          <span className="status-dot" aria-hidden="true" />
          {serverText ?? STATUS_TEXT[phase]}
        </span>

        <button className="ghost-btn" onClick={onReset} disabled={!canReset}>
          New conversation
        </button>
      </div>
    </header>
  );
}

export default TopBar;
