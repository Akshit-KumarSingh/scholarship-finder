import { useChat } from "../../hooks/useChat.js";
import ChatMessage from "./ChatMessage.jsx";
import AskBox from "./AskBox.jsx";

export default function ChatSection() {
  const { messages, draft, setDraft, thinking, onAsk } = useChat();

  return (
    <section id="ask" className="card chat" aria-label="Ask a question">
      {messages.length > 0 && (
        <div className="chat__log">
          {messages.map((m, i) => (
            <ChatMessage key={i} message={m} />
          ))}
        </div>
      )}
      <AskBox draft={draft} setDraft={setDraft} thinking={thinking} onAsk={onAsk} />
    </section>
  );
}
