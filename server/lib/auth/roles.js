/**
 * The three roles, lowest to highest.
 *   viewer      students: eligibility, chat, search, compare
 *   admin       + upload, review, approve/reject, ingest scholarships
 *   superadmin  + manage users (promote / demote). Created only by
 *               scripts/create-superadmin.js, never through the website.
 */
export const ROLES = ["viewer", "admin", "superadmin"];
const RANK = { viewer: 0, admin: 1, superadmin: 2 };

/** True when `role` is at least `minimum`. Unknown roles get nothing. */
export const hasRole = (role, minimum) =>
  role in RANK && minimum in RANK && RANK[role] >= RANK[minimum];
