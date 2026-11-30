// STATE LAYER — one shared store for the whole app.
// It only HOLDS data (form, loading flags, results, chat, error).
// It does not fetch anything; the hooks layer decides when values change.

import { createContext, useContext, useState } from "react";
import { BLANK_FORM } from "../utils/constants.js";

const AppStateContext = createContext(null);

export function AppStateProvider({ children }) {
  // Eligibility
  const [form, setForm] = useState(BLANK_FORM);
  const [verdict, setVerdict] = useState(null); // server result (profile + schemes)
  const [checking, setChecking] = useState(false); // loading flag

  // Chat
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false); // loading flag

  // Shared
  const [error, setError] = useState(null);

  const value = {
    form, setForm,
    verdict, setVerdict,
    checking, setChecking,
    messages, setMessages,
    draft, setDraft,
    thinking, setThinking,
    error, setError,
  };

  return (
    <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error("useAppState must be used inside <AppStateProvider>");
  return ctx;
}
