// One labelled bar in the summary card. Pure display: props in, markup out.
export default function ProgressBar({ label, count, width, color }) {
  return (
    <div className="bar">
      <div className="bar__label">
        <span>{label}</span>
        <strong>{count}</strong>
      </div>
      <div className="bar__track">
        <div className={`bar__fill bar__fill--${color}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
