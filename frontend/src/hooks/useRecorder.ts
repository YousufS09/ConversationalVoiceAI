import { useRef, useState } from "react";

export function useRecorder(
  setTranscript: (value: string) => void,
  setResponse: (value: string) => void
) {
  const [isRecording, setIsRecording] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const finalBufferRef = useRef("");

  // 🔥 DOWNSAMPLER (CRITICAL FIX)
  const downsample = (
    buffer: Float32Array,
    inRate: number,
    outRate: number
  ) => {
    if (outRate === inRate) return buffer;

    const ratio = inRate / outRate;
    const newLength = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const start = Math.round(i * ratio);
      const end = Math.round((i + 1) * ratio);

      let sum = 0;
      let count = 0;

      for (let j = start; j < end && j < buffer.length; j++) {
        sum += buffer[j];
        count++;
      }

      result[i] = count ? sum / count : 0;
    }

    return result;
  };

  const startRecording = async () => {
    finalBufferRef.current = "";
    setTranscript("");

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    streamRef.current = stream;

    const audioContext = new AudioContext();
    audioContextRef.current = audioContext;

    const source = audioContext.createMediaStreamSource(stream);

    const processor = audioContext.createScriptProcessor(2048, 1, 1);
    processorRef.current = processor;

    const socket = new WebSocket("ws://127.0.0.1:8000/ws");
    socketRef.current = socket;

    socket.onmessage = (event) => {
      const msg = event.data;

      if (msg.startsWith("PARTIAL:")) {
        const text = msg.replace("PARTIAL:", "").trim();
        setTranscript(finalBufferRef.current + " " + text);
      }

      if (msg.startsWith("FINAL:")) {
        const text = msg.replace("FINAL:", "").trim();
        finalBufferRef.current += " " + text;
        setTranscript(finalBufferRef.current.trim());
      }
    };

    source.connect(processor);
    processor.connect(audioContext.destination);

    processor.onaudioprocess = (event) => {
      if (!event.inputBuffer) return;

      const input = event.inputBuffer.getChannelData(0);

      const downsampled = downsample(
        input,
        audioContext.sampleRate,
        16000
      );

      const pcm = new Int16Array(downsampled.length);

      for (let i = 0; i < downsampled.length; i++) {
        const s = Math.max(-1, Math.min(1, downsampled[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }

      if (socket.readyState === WebSocket.OPEN) {
        socket.send(pcm.buffer);
      }
    };

    setIsRecording(true);
  };

  const stopRecording = async () => {
  setIsRecording(false);

  const finalText = finalBufferRef.current.trim();

  console.log("Sending to backend:", finalText);

  if (!finalText) {
    setResponse("No speech detected");
    return;
  }

  try {
    const res = await fetch("http://127.0.0.1:8000/process", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ text: finalText })
    });

    const data = await res.json();

    console.log("Backend response:", data);

    const aiResponse =
      data?.reply ??
      data?.response ??
      data?.message ??
      data?.result ??
      "No valid response received";

    setResponse(aiResponse);

    setTimeout(() => {
      processorRef.current?.disconnect();
      audioContextRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      socketRef.current?.close();
    }, 100);

  } catch (error) {
    console.error("Backend call failed:", error);
    setResponse("Error contacting backend");

    setTimeout(() => {
      processorRef.current?.disconnect();
      audioContextRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      socketRef.current?.close();
    }, 100);
  }
};

  return {
    startRecording,
    stopRecording,
    isRecording,
  };
}