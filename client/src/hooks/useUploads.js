// HOOKS LAYER — the list of uploaded schemes, refreshed while jobs run.
import { useCallback, useEffect, useState } from "react";
import * as api from "../api/index.js";
import { BUSY } from "../utils/adminLabels.js";
import { usePolling } from "./usePolling.js";

export function useUploads() {
  const [uploads, setUploads] = useState(null);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setUploads(await api.listUploads());
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);
  usePolling(refresh, Boolean(uploads?.some((u) => BUSY.has(u.status))));

  /** Run an action (retry, delete…), then reload the list. Returns an error message or null. */
  const act = useCallback(
    async (fn) => {
      try {
        await fn();
        await refresh();
        return null;
      } catch (e) {
        await refresh();
        return e.message;
      }
    },
    [refresh],
  );

  return { uploads, error, refresh, act };
}
