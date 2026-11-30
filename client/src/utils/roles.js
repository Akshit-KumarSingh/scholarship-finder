// Same order as the server (server/lib/auth/roles.js). Used only to decide
// what to SHOW; the server makes the real permission decisions.
const RANK = { viewer: 0, admin: 1, superadmin: 2 };
export const hasRole = (user, minimum) => Boolean(user) && (RANK[user.role] ?? -1) >= RANK[minimum];
export const ROLE_LABEL = { viewer: "Student", admin: "Admin", superadmin: "Superadmin" };
