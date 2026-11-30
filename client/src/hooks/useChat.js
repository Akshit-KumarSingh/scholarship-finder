// HOOKS LAYER — chat logic: build history, call the agent, update messages.
import { useAppState } from "../state/AppStateContext.jsx";
import { sendChat } from "../api/index.js";

export const ASK_INPUT_ID = "ask-input";

export function useChat() {
  const {
    messages, setMessages,
    draft, setDraft,
    thinking, setThinking,
    verdict, setError,
  } = useAppState();

  async function onAsk(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || thinking) return;

    const history = messages.flatMap((m) => [
      { role: "user", content: m.question },
      { role: "assistant", content: m.answer },
    ]);

    setMessages((m) => [...m, { question: text, answer: null, trace: [] }]);
    setDraft("");
    setThinking(true);
    setError(null);

    try {
      // Once the form has been checked, the agent gets exactly those details.
      const res = await sendChat(text, history, verdict?.profile_used ?? null);
      setMessages((m) =>
        m.map((msg, i) =>
          i === m.length - 1 ? { ...msg, answer: res.answer, trace: res.trace } : msg,
        ),
      );
    } catch (err) {
      setError(err.message);
      setMessages((m) => m.slice(0, -1));
    } finally {
      setThinking(false);
    }
  }

  // Used by the "Ask what documents it needs" button on a scheme card.
  function askAbout(scheme) {
    setDraft(`What documents do I need for ${scheme.name}?`);
    document.getElementById(ASK_INPUT_ID)?.focus();
  }

  return { messages, draft, setDraft, thinking, onAsk, askAbout };
}
