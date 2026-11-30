// HOOKS LAYER — user management (superadmin only; the server enforces it).
import { useCallback, useEffect, useState } from "react";
import * as api from "../api/index.js";

export function useUsers() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setUsers(await api.listUsers());
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function changeRole(id, role) {
    setBusyId(id);
    setError(null);
    try {
      await api.setUserRole(id, role);
    } catch (e) {
      setError(e.message); // e.g. "the last superadmin can't be demoted"
    } finally {
      setBusyId(null);
      await refresh();
    }
  }

  return { users, error, busyId, changeRole };
}
