// HOOKS LAYER — login state + role checks for components.
import { useAuthState } from "../state/AuthContext.jsx";
import { hasRole } from "../utils/roles.js";

export function useAuth() {
  const auth = useAuthState();
  return {
    ...auth,
    isAdmin: hasRole(auth.user, "admin"),
    isSuperadmin: hasRole(auth.user, "superadmin"),
  };
}
