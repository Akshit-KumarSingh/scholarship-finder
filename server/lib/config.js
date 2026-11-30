import "dotenv/config";

export const config = {
  mongoUri: process.env.MONGODB_URI,
  dbName: process.env.DB_NAME || "scholarships",

  vectorBackend: process.env.VECTOR_BACKEND || "memory",
  atlasVectorIndex: process.env.ATLAS_VECTOR_INDEX || "vector_index",

  embedProvider: process.env.EMBED_PROVIDER || "local",

  llmBaseUrl: process.env.LLM_BASE_URL,
  llmApiKey: process.env.LLM_API_KEY,
  llmModel: process.env.LLM_MODEL || "gemini-2.0-flash",

  port: Number(process.env.PORT || 3000),

  // ---- Login (Phase 1) ----
  isProd: process.env.NODE_ENV === "production",
  // How many proxies sit in front of the server in production, so rate limits
  // see the real visitor IP: 1 = Render only; 2 = Vercel rewrite + Render.
  trustProxy: Number(process.env.TRUST_PROXY || 1),
  jwtSecret: process.env.JWT_SECRET,
  // How long a login lasts before the student must log in again.
  sessionHours: Number(process.env.SESSION_HOURS || 24),
  // Websites allowed to call this API from a browser (comma-separated).
  // With the Vite dev proxy / Vercel rewrite the browser sees one site, so
  // this mainly matters if you call the API from another origin.
  clientOrigins: (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

// Embedding width depends on the provider. Atlas index config must match this
// number exactly or $vectorSearch fails with an unhelpful error.
export const EMBED_DIMS = config.embedProvider === "openai" ? 1536 : 384;

export function assertConfig() {
  const missing = [];
  if (!config.mongoUri) missing.push("MONGODB_URI");
  if (!config.llmApiKey) missing.push("LLM_API_KEY");
  if (!config.jwtSecret) missing.push("JWT_SECRET");
  else if (config.jwtSecret.length < 32) {
    console.error("JWT_SECRET is too short: use at least 32 random characters (see .env.example).");
    process.exit(1);
  }
  if (missing.length) {
    console.error(`Missing in .env: ${missing.join(", ")}`);
    process.exit(1);
  }
}
