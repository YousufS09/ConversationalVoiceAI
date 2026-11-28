import { useState } from "react";
import Header from "./components/Header";
import VoiceRecorder from "./components/VoiceRecorder";
import TranscriptBox from "./components/TranscriptBox";
import StatusIndicator from "./components/StatusIndicator";
import ResponseBox from "./components/ResponseBox";

function App() {
  const [transcript, setTranscript] = useState("");
  const [status, setStatus] = useState("Idle");
  const [response, setResponse] = useState("");

  return (
    <div className="app-container">
      <Header />

      <StatusIndicator status={status} />

      <VoiceRecorder
        setStatus={setStatus}
        setTranscript={setTranscript}
        setResponse={setResponse}
         response={response}
      />

      <TranscriptBox transcript={transcript} />

      <ResponseBox response={response} />
    </div>
  );
}

export default App;