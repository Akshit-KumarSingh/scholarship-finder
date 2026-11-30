import { get, ping } from "./httpClient.js";

// GET /api/schemes — full scheme list (not used by the UI yet).
export const getSchemes = () => get("/api/schemes");

// Free hosting tiers sleep when idle. Pinging on page load wakes the server
// while the student is still filling in the form. Failures are ignored.
export const wakeServer = () => ping("/api/health");
