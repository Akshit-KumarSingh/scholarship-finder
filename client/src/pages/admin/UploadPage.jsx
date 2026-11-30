import { useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../../api/index.js";
import { usePolling } from "../../hooks/usePolling.js";
import { StatusChip } from "../../components/admin/StatusChip.jsx";
import { BUSY, sizeKb } from "../../utils/adminLabels.js";

const MAX = 10 * 1024 * 1024;
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");

export default function UploadPage() {
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ name: "", scheme_id: "", source_url: "", apply_url: "", academic_year: "" });
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null); // 0..100 while sending
  const [result, setResult] = useState(null); // the upload once accepted
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Follow the background extraction until it finishes.
  usePolling(
    async () => setResult(await api.getUpload(result.scheme_id)),
    Boolean(result && BUSY.has(result.status)),
    2500,
  );

  function pickFile(f) {
    setError(null);
    if (!f) return setFile(null);
    // Quick checks for a friendly message. The server checks again (for real).
    if (!/\.pdf$/i.test(f.name)) return setError("Please choose a .pdf file.");
    if (f.size === 0) return setError("That file is empty.");
    if (f.size > MAX) return setError(`That file is ${sizeKb(f.size)}. The limit is 10 MB.`);
    setFile(f);
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!file) return setError("Choose a PDF first.");
    setError(null);
    setProgress(0);
    const fd = new FormData();
    fd.append("pdf", file);
    for (const [k, v] of Object.entries(form)) if (v.trim()) fd.append(k, v.trim());
    try {
      setResult(await api.uploadScheme(fd, setProgress));
    } catch (err) {
      setError(err.message);
    } finally {
      setProgress(null);
    }
  }

  function again() {
    setFile(null);
    setResult(null);
    setForm({ name: "", scheme_id: "", source_url: "", apply_url: "", academic_year: "" });
  }

  if (result) {
    return (
      <section className="card upload-done" aria-live="polite">
        <h2>{result.name}</h2>
        <p>
          ID <code>{result.scheme_id}</code> · <StatusChip status={result.status} />
        </p>
        {BUSY.has(result.status) && <p className="muted">Reading the PDF and extracting fields. This usually takes under a minute…</p>}
        {result.status === "in_review" && <p>Extraction finished. Nothing is live yet: a person has to review every field first.</p>}
        {result.error && <div className="error">{result.error}</div>}
        <div className="row-actions">
          <Link className="btn" to={`/admin/schemes/${result.scheme_id}`}>
            {result.status === "in_review" ? "Review it now" : "Open"}
          </Link>
          <button type="button" className="ghost" onClick={again}>Upload another</button>
        </div>
      </section>
    );
  }

  return (
    <section className="card upload-card">
      <div className="card__head">
        <h2>Upload a scheme PDF</h2>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <form className="form" onSubmit={onSubmit}>
        <label>
          Official PDF (text-based, up to 10 MB)
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => pickFile(e.target.files?.[0])} />
          {file && <span className="hint">{file.name} · {sizeKb(file.size)}</span>}
        </label>
        <label>
          Scheme name
          <input value={form.name} onChange={set("name")} required placeholder="e.g. PM YASASVI Scholarship" />
        </label>
        <label>
          Scheme ID (optional)
          <input value={form.scheme_id} onChange={set("scheme_id")} placeholder={slug(form.name) || "made from the name"} />
          <span className="hint">Lowercase letters, numbers and dashes. Leave empty to use: {slug(form.name) || "…"}</span>
        </label>
        <div className="row">
          <label>
            Official page URL
            <input type="url" value={form.source_url} onChange={set("source_url")} placeholder="https://…" />
          </label>
          <label>
            Apply URL
            <input type="url" value={form.apply_url} onChange={set("apply_url")} placeholder="https://…" />
          </label>
        </div>
        <label>
          Academic year
          <input value={form.academic_year} onChange={set("academic_year")} placeholder="2026-27" pattern="\d{4}-\d{2}" />
          <span className="hint">Needed before approval. You can also fill it in during review.</span>
        </label>

        {progress !== null && (
          <div className="bar" aria-label="Upload progress">
            <div className="bar__label">
              <span>{progress < 100 ? "Uploading…" : "Saving…"}</span>
              <strong>{progress}%</strong>
            </div>
            <div className="bar__track">
              <div className="bar__fill bar__fill--blue" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}
        <button className="btn" type="submit" disabled={progress !== null}>
          {progress !== null ? "Uploading…" : "Upload and extract"}
        </button>
      </form>
    </section>
  );
}
