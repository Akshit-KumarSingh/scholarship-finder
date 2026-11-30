/**
 * Builds the Express app without starting it, so tests can run it on a
 * random port with a fake user store. index.js starts the real server.
 */
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { authenticate } from "./lib/auth/middleware.js";
import { config } from "./lib/config.js";
import { runAgent } from "./lib/agent.js";
import { check_eligibility } from "./lib/tools.js";
import { schemes } from "./lib/db.js";
import { ProfileSchema, ChatSchema, describeError } from "./lib/validate.js";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { adminSchemesRouter, adminOverviewRouter } from "./routes/adminSchemes.js";

export function createApp({ userStore, limits, admin } = {}) {
  const app = express();

  // On Render the app sits behind a proxy: trust it so rate limits see the
  // real visitor IP and secure cookies work.
  if (config.isProd) app.set("trust proxy", config.trustProxy);

  // Only listed sites may call the API from a browser, with cookies.
  app.use(cors({ origin: config.clientOrigins, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) =>
    res.json({
      ok: true,
      vectorBackend: config.vectorBackend,
      embedProvider: config.embedProvider,
      model: config.llmModel,
    }),
  );

  app.use("/api/auth", authRouter(userStore, limits));
  app.use("/api/admin/users", usersRouter(userStore));
  // `admin` = { uploadStore, pdfStorage, extractionQueue, ingestionQueue,
  //             liveSchemeExists, liveCollections, onLiveChange, maxPdfBytes }
  if (admin) {
    app.use("/api/admin/schemes", adminSchemesRouter({ userStore, ...admin }));
    app.use("/api/admin/overview", adminOverviewRouter({ userStore, ...admin }));
  }

  // ---- Student features: any logged-in user (viewer, admin, superadmin). ----
  const loggedIn = authenticate(userStore);

  // Each chat message costs LLM calls; cap it per user (not per IP, so a
  // whole college on one Wi-Fi isn't blocked together).
  const chatLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: limits?.chatPer10Min ?? 30,
    keyGenerator: (req) => String(req.user._id),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "You're sending messages too fast. Wait a few minutes and try again.", code: "rate_limited" },
  });

  app.get("/api/schemes", loggedIn, async (_req, res, next) => {
    try {
      const col = await schemes();
      const rows = await col
        .find({}, { projection: { _id: 0, sections: 0 } })
        .sort({ deadline: 1 })
        .toArray();
      res.json(rows);
    } catch (e) {
      next(e);
    }
  });

  // Direct filter, no LLM. Used by the profile form, and for debugging:
  // if this is wrong, the agent has no chance.
  app.post("/api/eligibility", loggedIn, async (req, res, next) => {
    const parsed = ProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: describeError(parsed.error) });
    }
    try {
      res.json(await check_eligibility(parsed.data));
    } catch (e) {
      next(e);
    }
  });

  // `profile` is optional: the form sends it once the student has checked
  // eligibility, so the agent works from what they actually entered.
  app.post("/api/chat", loggedIn, chatLimit, async (req, res, next) => {
    const parsed = ChatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: describeError(parsed.error) });
    }
    try {
      const { message, history, profile } = parsed.data;
      res.json(await runAgent(message, history, profile ?? null));
    } catch (e) {
      next(e);
    }
  });

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found", code: "not_found" }));

  // Bad JSON body → 400. Anything else → 500, without internal details in production.
  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Request body is not valid JSON", code: "invalid" });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ error: "Request body is too large", code: "too_large" });
    }
    console.error(err);
    res.status(500).json({
      error: config.isProd ? "Something went wrong on the server" : err.message,
      code: "server_error",
    });
  });

  return app;
}
