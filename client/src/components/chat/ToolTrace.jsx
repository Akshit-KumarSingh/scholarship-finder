// Collapsible list of the agent's tool calls for one answer.
export default function ToolTrace({ trace }) {
  if (!trace?.length) return null;
  return (
    <details className="trace">
      <summary>{trace.length} tool calls</summary>
      <ol>
        {trace.map((t, j) => (
          <li key={j}>
            <code>{t.tool}</code>
            <span>{t.summary}</span>
            <pre className="trace__args">{JSON.stringify(t.args)}</pre>
            {t.dropped?.length > 0 && (
              <span className="trace__dropped">
                Removed details you never gave: {t.dropped.join(", ")}
              </span>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
