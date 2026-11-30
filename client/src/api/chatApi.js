import { post } from "./httpClient.js";

// POST /api/chat — the agent that searches the scheme documents.
// `profile` is the one the server last checked (or null): the agent then
// works from what the student actually entered instead of guessing.
export const sendChat = (message, history, profile = null) =>
  post("/api/chat", { message, history, profile });
