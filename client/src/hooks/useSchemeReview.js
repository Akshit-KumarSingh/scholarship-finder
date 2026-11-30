// HOOKS LAYER — one scheme's review screen.
// Decisions are collected in the browser first ("staged"), then saved in one
// go. The server applies all of them or none, and records who made each one.
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api/index.js";
import { BUSY } from "../utils/adminLabels.js";
import { usePolling } from "./usePolling.js";

export function useSchemeReview(id) {
  const [upload, setUpload] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [staged, setStaged] = useState({}); // key -> { decision, value?, note? }
  const [meta, setMeta] = useState({}); // academic_year / source_url / apply_url edits
  const [fieldErrors, setFieldErrors] = useState({}); // key -> message from the server
  const [message, setMessage] = useState(null); // { tone: "error" | "ok", text }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUpload(await api.getUpload(id));
      setLoadError(null);
    } catch (e) {
      setLoadError(e.status === 404 ? "No such scheme upload." : e.message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);
  usePolling(load, Boolean(upload && BUSY.has(upload.status)));

  const stage = (key, decision, extra = {}) => {
    setStaged((s) => ({ ...s, [key]: { decision, ...extra } }));
    setFieldErrors((e) => ({ ...e, [key]: undefined }));
  };
  const unstage = (key) =>
    setStaged((s) => {
      const { [key]: _gone, ...rest } = s;
      return rest;
    });

  const unsaved = Object.keys(staged).length + Object.keys(meta).length;

  async function run(fn, okText) {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      if (r) setUpload(r);
      else await load();
      if (okText) setMessage({ tone: "ok", text: okText });
      return true;
    } catch (e) {
      if (e.details?.errors) {
        setFieldErrors(Object.fromEntries(e.details.errors.map((x) => [x.key, x.error])));
      }
      const extra = e.details?.blockers?.length ? ` (${e.details.blockers.length} item(s) still open)` : "";
      setMessage({ tone: "error", text: e.message + extra, stale: e.code === "stale" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(async () => {
      const decisions = Object.entries(staged).map(([key, d]) => ({ key, ...d }));
      const r = await api.saveReview(id, upload.rev, decisions, meta);
      setStaged({});
      setMeta({});
      setFieldErrors({});
      return r;
    }, "Saved. Every decision is recorded with your name and the time.");

  const reloadDiscarding = async () => {
    setStaged({});
    setMeta({});
    setFieldErrors({});
    setMessage(null);
    await load();
  };

  const actions = {
    save,
    approve: () => run(() => api.approveScheme(id), "Approved. It's going live now (this page updates by itself)."),
    reject: (reason) => run(() => api.rejectScheme(id, reason), "Rejected."),
    retryExtraction: () => run(() => api.retryExtraction(id), "Extraction restarted."),
    retryIngest: () => run(() => api.retryIngest(id), "Trying again to make it live."),
    reopen: () => run(() => api.reopenScheme(id), "Reopened. Students still see the live version until you approve again."),
    remove: () => run(() => api.deleteScheme(id), null),
    reloadDiscarding,
  };

  // Fields that still need a human decision (and aren't staged yet).
  const openKeys = useMemo(
    () => (upload?.review ? Object.entries(upload.review.fields).filter(([k, f]) => !f.review && !staged[k]).map(([k]) => k) : []),
    [upload, staged],
  );

  return { upload, loadError, staged, stage, unstage, meta, setMeta, fieldErrors, message, busy, unsaved, openKeys, actions };
}
