// Plain-English labels for the statuses the server uses.
export const STATUS_LABEL = {
  extracting: "Extracting…",
  extraction_failed: "Extraction failed",
  in_review: "Needs review",
  rejected: "Rejected",
  ingesting: "Going live…",
  ingest_failed: "Going live failed",
  ingested: "Live",
};
export const STATUS_TONE = {
  extracting: "busy",
  ingesting: "busy",
  in_review: "warn",
  extraction_failed: "bad",
  ingest_failed: "bad",
  rejected: "muted",
  ingested: "good",
};
export const BUSY = new Set(["extracting", "ingesting"]);

// Per-field review status (from server/lib/verification.js)
export const FIELD_STATUS_LABEL = {
  pending: "Evidence OK, waiting for you",
  needs_review: "Check carefully",
  not_found: "Model found nothing",
  verified: "Approved",
  corrected: "Corrected",
  confirmed_missing: "Confirmed not in PDF",
};
export const FIELD_STATUS_TONE = { pending: "busy", needs_review: "bad", not_found: "warn", verified: "good", corrected: "good", confirmed_missing: "good" };

export const CATEGORY_OPTIONS = ["ALL", "GENERAL", "OBC", "SC", "ST", "EWS", "MINORITY"];
export const LEVEL_OPTIONS = ["SCHOOL", "DIPLOMA", "UG", "PG"];

export function showValue(v) {
  if (v === null || v === undefined || v === "") return "—";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number" && v >= 1000) return v.toLocaleString("en-IN");
  return String(v);
}

export const when = (d) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export const sizeKb = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);
