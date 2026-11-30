import Icon from "../common/Icon.jsx";
import { ASK_INPUT_ID } from "../../hooks/useChat.js";

export default function AskBox({ draft, setDraft, thinking, onAsk }) {
  return (
    <div className="ask">
      <div className="ask__label">
        <Icon.Sparkle /> What would you like to know next?
      </div>
      <form className="ask__box" onSubmit={onAsk}>
        <input
          id={ASK_INPUT_ID}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="What documents do I need? Which one pays more?"
          aria-label="Ask a question"
        />
        <button
          type="submit"
          className="round-btn round-btn--dark"
          disabled={thinking || !draft.trim()}
          aria-label="Ask"
        >
          <Icon.Send />
        </button>
      </form>
    </div>
  );
}
