/**
 * authenticate      → who is this? (401 if not logged in / token bad)
 * requireRole(min)  → are they allowed? (403 if their role is too low)
 * authorizeAdmin    = requireRole("admin")       admin or superadmin
 * authorizeSuperadmin = requireRole("superadmin")
 *
 * The frontend hides admin pages too, but that is only for looks.
 * These checks on the server are what actually protect the data.
 */
import { COOKIE_NAME, readToken } from "./tokens.js";
import { hasRole } from "./roles.js";

const deny = (res, status, code, error) => res.status(status).json({ error, code });

export function authenticate(userStore) {
  return async (req, res, next) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return deny(res, 401, "not_logged_in", "Please log in");

    let claims;
    try {
      claims = readToken(token);
    } catch (e) {
      return deny(res, 401, e.code, e.message);
    }

    try {
      const user = await userStore.findById(claims.userId);
      // Deleted user, or a token from before a logout / role change.
      if (!user || user.tokenVersion !== claims.ver) {
        return deny(res, 401, "revoked", "Your session has ended. Please log in again.");
      }
      req.user = user; // role comes from the database, never from the request
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function requireRole(minimum) {
  return (req, res, next) => {
    if (!req.user) return deny(res, 401, "not_logged_in", "Please log in");
    if (!hasRole(req.user.role, minimum)) {
      return deny(res, 403, "forbidden", "You don't have permission to do this");
    }
    next();
  };
}

export const authorizeAdmin = requireRole("admin");
export const authorizeSuperadmin = requireRole("superadmin");
