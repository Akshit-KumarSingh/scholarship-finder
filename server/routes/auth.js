/**
 * POST /api/auth/register   { name, email, password }  → 201 { user }   (always a viewer)
 * POST /api/auth/login      { email, password }        → 200 { user }
 * POST /api/auth/logout                                → 200 { ok: true }
 * GET  /api/auth/me                                    → 200 { user }   or 401
 */
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { RegisterSchema, LoginSchema, describeError } from "../lib/validate.js";
import { hashPassword, checkPassword, DUMMY_HASH } from "../lib/auth/password.js";
import { COOKIE_NAME, signToken, cookieOptions, readToken } from "../lib/auth/tokens.js";
import { authenticate } from "../lib/auth/middleware.js";
import { publicUser } from "../lib/users.js";

const limiter = (max, minutes, what) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: `Too many ${what} attempts. Try again in ${minutes} minutes.`, code: "rate_limited" },
  });

export function authRouter(userStore, { loginLimit = 10, registerLimit = 5 } = {}) {
  const r = Router();
  const setSession = (res, user) => res.cookie(COOKIE_NAME, signToken(user), cookieOptions());

  r.post("/register", limiter(registerLimit, 60, "sign-up"), async (req, res, next) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: describeError(parsed.error), code: "invalid" });
    try {
      const { name, email, password } = parsed.data;
      // No role is read from the request: create() defaults to viewer.
      const user = await userStore.create({ name, email, passwordHash: await hashPassword(password) });
      setSession(res, user);
      res.status(201).json({ user: publicUser(user) });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message, code: e.code });
      next(e);
    }
  });

  r.post("/login", limiter(loginLimit, 15, "login"), async (req, res, next) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: describeError(parsed.error), code: "invalid" });
    try {
      const { email, password } = parsed.data;
      const user = await userStore.findByEmail(email);
      // Same message and same time for "no such email" and "wrong password".
      const ok = await checkPassword(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok) {
        return res.status(401).json({ error: "Email or password is incorrect", code: "bad_credentials" });
      }
      setSession(res, user);
      res.json({ user: publicUser(user) });
    } catch (e) {
      next(e);
    }
  });

  // Logs out on every device: older tokens stop working.
  r.post("/logout", async (req, res, next) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (token) {
        try {
          const { userId, ver } = readToken(token);
          const user = await userStore.findById(userId);
          if (user && user.tokenVersion === ver) await userStore.bumpTokenVersion(userId);
        } catch {
          // expired or invalid token: nothing to revoke
        }
      }
      const { maxAge: _ignored, ...opts } = cookieOptions();
      res.clearCookie(COOKIE_NAME, opts);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  r.get("/me", authenticate(userStore), (req, res) => res.json({ user: publicUser(req.user) }));

  return r;
}
