type Props = {
  status: string;
};

function StatusIndicator({ status }: Props) {
  return (
    <div className="status-wrapper">
      <div className="status-box">
        <div className="status-dot"></div>

        <div>
          <span className="status-label">System Status</span>
          <h3>{status}</h3>
        </div>
      </div>
    </div>
  );
}

export default StatusIndicator;