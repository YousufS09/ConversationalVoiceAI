type Props = { response: string };

function ResponseBox({ response }: Props) {
  return (
    <div className="card">
      <h2>Assistant Response</h2>
      <p>{response || "No response yet"}</p>
    </div>
  );
}

export default ResponseBox;