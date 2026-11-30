// STATE LAYER — who is logged in. Shared by every page.
// The real proof of login is the HTTP-only cookie, which this code can't
// even read; `user` is just what the server last said about us.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as api from "../api/index.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // true until we've asked the server once

  useEffect(() => {
    // Any 401 from any request (expired, revoked, role changed) → logged out.
    api.onUnauthorized(() => setUser(null));
    api
      .fetchMe()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => setUser(await api.login(email, password)), []);
  const register = useCallback(async (name, email, password) => setUser(await api.register(name, email, password)), []);
  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthState() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuthState must be used inside <AuthProvider>");
  return ctx;
}
