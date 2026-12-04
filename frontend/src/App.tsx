import { useEffect, useRef, useState } from "react";
import TopBar from "./components/TopBar";
import MessageList, { type Message } from "./components/MessageList";
import VoiceDock from "./components/VoiceDock";
import { useConversation } from "./hooks/useConversation";
import { useServerStatus, type ServerStatus } from "./hooks/useServerStatus";
import { speak } from "./lib/speaker";
import { loadConversation, saveConversation } from "./lib/storage";

const SERVER_NOTICE: Partial<Record<ServerStatus, string>> = {
  offline: "Can't reach the assistant server. Start the backend; this page reconnects on its own.",
  unconfigured: "The server has no Groq API key. Set GROQ_API_KEY in backend/.env, then restart it.",
};

function App() {
  // Restore the conversation saved before the last page refresh, if any.
  const [saved] = useState(loadConversation);
  const [messages, setMessages] = useState<Message[]>(() => saved?.messages ?? []);
  const [liveText, setLiveText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const server = useServerStatus();

  const nextIdRef = useRef(
    (saved?.messages ?? []).reduce((max, m) => Math.max(max, m.id), 0) + 1
  );
  const orbRef = useRef<HTMLButtonElement>(null);

  const addMessage = (role: Message["role"], text: string) => {
    const id = nextIdRef.current++;
    setMessages((prev) => [...prev, { id, role, text }]);
  };

  const conversation = useConversation({
    onLiveText: setLiveText,
    onUserMessage: (text) => addMessage("user", text),
    onAssistantMessage: (text) => addMessage("assistant", text),
    // Drive the orb ring straight from the mic level, without re-rendering.
    onLevel: (level) => orbRef.current?.style.setProperty("--level", level.toFixed(3)),
    onNotice: setNotice,
  }, saved?.sessionId);

  const { sessionId } = conversation;
  useEffect(() => {
    saveConversation({ sessionId, messages });
  }, [sessionId, messages]);

  const unavailable = server === "offline" || server === "unconfigured";

  const toggle = () => {
    if (conversation.isActive) conversation.end();
    else conversation.start();
  };

  const reset = () => {
    conversation.reset();
    setMessages([]);
    setLiveText("");
  };

  const replay = (text: string) => {
    setNotice(null);
    speak(text).catch((error) => {
      console.error("Replay failed:", error);
      setNotice("The reply couldn't be played aloud. Check that the backend is running, then try again.");
    });
  };

  return (
    <div className="app">
      <TopBar
        phase={conversation.phase}
        server={server}
        canReset={messages.length > 0 || conversation.isActive}
        onReset={reset}
      />

      <main className="main">
        <MessageList
          messages={messages}
          liveText={liveText}
          thinking={conversation.phase === "thinking"}
          canReplay={!conversation.isActive}
          onReplay={replay}
        />
      </main>

      <VoiceDock
        phase={conversation.phase}
        notice={notice ?? (conversation.isActive ? null : (SERVER_NOTICE[server] ?? null))}
        voiceActive={conversation.voiceActive}
        unavailable={unavailable}
        orbRef={orbRef}
        onToggle={toggle}
        onSend={(text) => void conversation.sendText(text)}
      />
    </div>
  );
}

export default App;
