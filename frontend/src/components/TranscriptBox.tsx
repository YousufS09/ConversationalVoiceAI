type Props = { transcript: string };

function TranscriptBox({ transcript }: Props) {
  return (
    <div className="card">
      <h2>Live Transcript</h2>
      <p>{transcript || "Your speech transcript will appear here..."}</p>
    </div>
  );
}

export default TranscriptBox;