/**
 * Superadmin only.
 * GET   /api/admin/users              → 200 { users: [...] }
 * PATCH /api/admin/users/:id/role     { role } → 200 { user }
 */
import { Router } from "express";
import { authenticate, authorizeSuperadmin } from "../lib/auth/middleware.js";
import { RoleChangeSchema, describeError } from "../lib/validate.js";

export function usersRouter(userStore) {
  const r = Router();
  r.use(authenticate(userStore), authorizeSuperadmin);

  r.get("/", async (_req, res, next) => {
    try {
      res.json({ users: await userStore.list() });
    } catch (e) {
      next(e);
    }
  });

  r.patch("/:id/role", async (req, res, next) => {
    const parsed = RoleChangeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: describeError(parsed.error), code: "invalid" });
    try {
      res.json({ user: await userStore.setRole(req.params.id, parsed.data.role, req.user) });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message, code: e.code });
      next(e);
    }
  });

  return r;
}
