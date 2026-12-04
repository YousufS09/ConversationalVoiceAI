import { useEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CheckIcon, CopyIcon, PlayIcon } from "./Icons";

export type Message = {
  id: number;
  role: "user" | "assistant";
  text: string;
};

type Props = {
  messages: Message[];
  liveText: string;
  thinking: boolean;
  canReplay: boolean;
  onReplay: (text: string) => void;
};

const COPIED_MS = 1500;

// Links in replies open in a new tab and never get the opener.
const markdownComponents: Components = {
  a: ({ href, title, children }) => (
    <a href={href} title={title} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch (error) {
      console.error("Copy failed:", error);
    }
  };

  return (
    <button className="msg-action" onClick={copy} title="Copy this reply">
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function MessageList({ messages, liveText, thinking, canReplay, onReplay }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  // Keep the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, liveText, thinking]);

  if (messages.length === 0 && !liveText && !thinking) {
    return (
      <div className="thread thread-empty">
        <div className="empty">
          <h1>Ask anything, out loud.</h1>
          <p>
            Tap the microphone and start talking. Pause when you're done and
            the reply is read back to you. The mic then reopens, so you can keep
            going hands-free. Talk over a reply to cut it short, or type below
            if you'd rather not speak.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="thread">
      <ol className="messages">
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="msg msg-user">
              <p>{m.text}</p>
            </li>
          ) : (
            <li key={m.id} className="msg msg-assistant">
              {/* react-markdown never renders raw HTML, so replies can't inject markup. */}
              <div className="md">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {m.text}
                </ReactMarkdown>
              </div>
              <div className="msg-actions">
                <button
                  className="msg-action"
                  onClick={() => onReplay(m.text)}
                  disabled={!canReplay}
                  title={canReplay ? "Play this reply" : "End the conversation to replay"}
                >
                  <PlayIcon />
                  <span>Play</span>
                </button>
                <CopyButton text={m.text} />
              </div>
            </li>
          )
        )}

        {liveText && (
          <li className="msg msg-user msg-live" aria-live="polite">
            <p>{liveText}</p>
          </li>
        )}

        {thinking && (
          <li className="msg msg-assistant msg-thinking" aria-label="Working on a reply">
            <span className="dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </li>
        )}
      </ol>
      <div ref={endRef} />
    </div>
  );
}

export default MessageList;
