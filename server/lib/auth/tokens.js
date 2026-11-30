/**
 * Login tokens (JWT) stored in an HTTP-only cookie.
 *
 * The token holds only the user id and a version number, never the role.
 * Every request re-reads the user from MongoDB, so:
 *   - the role always comes from the database, not from the browser;
 *   - changing a role or logging out bumps `tokenVersion`, which makes every
 *     older token stop working immediately (no waiting for it to expire).
 */
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export const COOKIE_NAME = "sf_session";

export function signToken(user) {
  return jwt.sign({ ver: user.tokenVersion }, config.jwtSecret, {
    subject: String(user._id),
    expiresIn: `${config.sessionHours}h`,
    algorithm: "HS256",
  });
}

/** Returns { userId, ver } or throws an Error with code "expired" | "invalid". */
export function readToken(token) {
  try {
    const p = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    return { userId: p.sub, ver: p.ver };
  } catch (e) {
    const err = new Error(e.name === "TokenExpiredError" ? "Your login has expired" : "Invalid login token");
    err.code = e.name === "TokenExpiredError" ? "expired" : "invalid";
    throw err;
  }
}

export function cookieOptions() {
  return {
    httpOnly: true, // JavaScript in the page can't read it (protects against XSS theft)
    // "lax": the browser doesn't send it on requests started by other sites,
    // which blocks cross-site form attacks (CSRF). Works because the frontend
    // reaches the API through the same site (Vite proxy / Vercel rewrite).
    sameSite: "lax",
    secure: config.isProd, // HTTPS only in production
    path: "/",
    maxAge: config.sessionHours * 60 * 60 * 1000,
  };
}
