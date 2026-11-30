import { get, post } from "./httpClient.js";

// quiet401: "not logged in" is a normal answer here, not an error to react to.
export const fetchMe = () => get("/api/auth/me", { quiet401: true }).then((r) => r.user);
export const login = (email, password) => post("/api/auth/login", { email, password }, { quiet401: true }).then((r) => r.user);
export const register = (name, email, password) => post("/api/auth/register", { name, email, password }).then((r) => r.user);
export const logout = () => post("/api/auth/logout", undefined, { quiet401: true });
