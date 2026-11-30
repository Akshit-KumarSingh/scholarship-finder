import ReactMarkdown from "react-markdown";
import ToolTrace from "./ToolTrace.jsx";

// Links in answers open in a new tab.
const mdComponents = {
  a: (props) => <a {...props} target="_blank" rel="noreferrer" />,
};

export default function ChatMessage({ message: m }) {
  return (
    <div className="exchange">
      <p className="bubble bubble--q">{m.question}</p>
      {m.answer ? (
        <>
          <div className="bubble bubble--a bubble--md">
            <ReactMarkdown components={mdComponents}>{m.answer}</ReactMarkdown>
          </div>
          <ToolTrace trace={m.trace} />
        </>
      ) : (
        <div className="bubble bubble--a bubble--pending">Working through it…</div>
      )}
    </div>
  );
}
