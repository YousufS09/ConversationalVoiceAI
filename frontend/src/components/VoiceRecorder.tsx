import { useRecorder } from "../hooks/useRecorder";

/* ---------------- TEXT SPLITTER ---------------- */
function splitIntoSentences(text: string) {
  return (
    text
      .replace(/\n/g, " ")
      .match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []
  );
}

type Props = {
  setStatus: (value: string) => void;
  setTranscript: (value: string) => void;
  setResponse: (value: string) => void;
  response: string;
};

function VoiceRecorder({
  setStatus,
  setTranscript,
  setResponse,
  response,
}: Props) {
  const { isRecording, startRecording, stopRecording } =
    useRecorder(setTranscript, setResponse);

  /* ---------------- MIC HANDLER ---------------- */
  const handleMic = async () => {
    if (!isRecording) {
      setStatus("Listening...");
      await startRecording();
    } else {
      setStatus("Processing...");
      await stopRecording();
      setStatus("Completed");
    }
  };

  /* ---------------- ROBUST AUDIO PLAYBACK ---------------- */
  const playAudio = async (audioBlob: Blob) => {
    const arrayBuffer = await audioBlob.arrayBuffer();

    const audioContext = new AudioContext();
    const decoded = await audioContext.decodeAudioData(arrayBuffer);

    const source = audioContext.createBufferSource();
    source.buffer = decoded;
    source.connect(audioContext.destination);

    return new Promise<void>((resolve) => {
      source.onended = () => {
        audioContext.close();
        resolve();
      };
      source.start(0);
    });
  };

  /* ---------------- STREAMING TTS ---------------- */
  const speakResponse = async () => {
    try {
      if (!response?.trim()) {
        setStatus("No response to speak");
        return;
      }

      setStatus("Speaking...");

      const sentences = splitIntoSentences(response);

      for (const sentence of sentences) {
        const res = await fetch("http://127.0.0.1:8000/tts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: sentence }),
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(errText || "TTS failed");
        }

        const audioBlob = await res.blob();

        // 🚀 PLAY USING WEB AUDIO API (FIXED)
        await playAudio(audioBlob);
      }

      setStatus("Completed");
    } catch (err) {
      console.error("TTS Error:", err);
      setStatus("TTS Failed");
    }
  };

  return (
    <div className="voice-section">
      {/* ---------------- MIC BUTTON ---------------- */}
      <button
        className={isRecording ? "mic-btn active" : "mic-btn"}
        onClick={handleMic}
      >
        <div className="mic-inner-circle">
          {isRecording ? "⏹" : "🎤"}
        </div>
      </button>

      <p className="mic-text">
        {isRecording ? "Listening..." : "Tap to start speaking"}
      </p>

      {/* ---------------- SPEAK BUTTON ---------------- */}
      <button
        className="mic-btn speak-btn"
        onClick={speakResponse}
        style={{
          marginTop: "15px",
          background: "#4CAF50",
          color: "white",
        }}
      >
        🔊 Speak Response
      </button>
    </div>
  );
}

export default VoiceRecorder;