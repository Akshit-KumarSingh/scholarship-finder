// Human verification of one uploaded scheme.
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSchemeReview } from "../../hooks/useSchemeReview.js";
import FieldRow from "../../components/admin/FieldRow.jsx";
import { StatusChip } from "../../components/admin/StatusChip.jsx";
import { BUSY, sizeKb, when } from "../../utils/adminLabels.js";
import * as api from "../../api/index.js";

export default function ReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const r = useSchemeReview(id);
  const { upload } = r;
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  if (r.loadError) return <div className="card empty"><h2>{r.loadError}</h2><Link to="/admin/schemes">Back to the list</Link></div>;
  if (!upload) return <p className="muted">Loading…</p>;

  const editable = upload.status === "in_review";
  const review = upload.review;
  const metaVal = (k) => (k in r.meta ? r.meta[k] : upload[k] ?? "");
  const setMetaField = (k) => (e) => r.setMeta((m) => ({ ...m, [k]: e.target.value }));
  const canApprove = editable && r.unsaved === 0 && upload.blockers.length === 0;

  async function onDelete() {
    const live = upload.status === "ingested" || upload.ingest;
    if (!window.confirm(`Delete "${upload.name}"?${live ? "\n\nIt is live: students and the chatbot will stop seeing it." : ""}\n\nThis can't be undone.`)) return;
    if (await r.actions.remove()) navigate("/admin/schemes");
  }

  return (
    <div className="review">
      <div className="titlebar">
        <div>
          <p className="crumbs"><Link to="/admin/schemes">Schemes</Link> / {upload.scheme_id}</p>
          <h1>{upload.name}</h1>
          <p>
            <StatusChip status={upload.status} /> · uploaded by {upload.uploadedBy?.email} · {when(upload.createdAt)}
          </p>
        </div>
        <a className="ghost" href={api.pdfUrl(upload.scheme_id)} target="_blank" rel="noreferrer">
          Open PDF ({upload.pdf.filename}, {sizeKb(upload.pdf.size)})
        </a>
      </div>

      {r.message && (
        <div className={r.message.tone === "error" ? "error" : "notice"}>
          {r.message.text}
          {r.message.stale && <button type="button" className="link" onClick={r.actions.reloadDiscarding}>Reload (your unsaved changes will be lost)</button>}
        </div>
      )}
      {upload.error && <div className="error">{upload.error}</div>}
      {BUSY.has(upload.status) && <div className="notice">{upload.status === "extracting" ? "Extracting fields from the PDF…" : "Chunking and embedding so students and the chatbot can use it…"} This page updates by itself.</div>}

      {/* ---------- State-specific actions ---------- */}
      <div className="row-actions review__top-actions">
        {upload.status === "extraction_failed" && <button type="button" className="btn" disabled={r.busy} onClick={r.actions.retryExtraction}>Retry extraction</button>}
        {upload.status === "ingest_failed" && <button type="button" className="btn" disabled={r.busy} onClick={r.actions.retryIngest}>Retry going live</button>}
        {upload.status === "ingested" && (
          <>
            <span className="good-text">Live: {upload.ingest?.chunks} chunks, embedding {upload.ingest?.embedding}, approved by {upload.approvedBy} · {when(upload.approvedAt)}</span>
            <button type="button" className="ghost" disabled={r.busy} onClick={r.actions.reopen}>Edit (reopen review)</button>
          </>
        )}
        {upload.status === "rejected" && <span className="muted">Rejected: “{upload.rejectReason}”</span>}
        {!BUSY.has(upload.status) && <button type="button" className="ghost ghost--danger" onClick={onDelete}>Delete</button>}
      </div>

      {review && (
        <div className="review__grid">
          <div>
            <div className="review__toolbar">
              <label className="check">
                <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
                Only show fields still needing a decision ({r.openKeys.length})
              </label>
            </div>
            {upload.fieldSpecs
              .filter((s) => !onlyOpen || r.openKeys.includes(s.key))
              .map((spec) => (
                <FieldRow
                  key={`${spec.key}-${upload.rev}`}
                  spec={spec}
                  field={review.fields[spec.key]}
                  staged={r.staged[spec.key]}
                  error={r.fieldErrors[spec.key]}
                  editable={editable}
                  onStage={(decision, extra) => r.stage(spec.key, decision, extra)}
                  onUnstage={() => r.unstage(spec.key)}
                />
              ))}

            <details className="card pages">
              <summary>Text read from the PDF ({review.pages.length} pages)</summary>
              {(upload.pages ?? []).map((p) => (
                <div key={p.page}>
                  <h4>Page {p.page}</h4>
                  <pre>{p.text || "(no text on this page)"}</pre>
                </div>
              ))}
            </details>
          </div>

          {/* ---------- Side panel: details, blockers, save/approve ---------- */}
          <aside className="review__side">
            <section className="card">
              <h3>Scheme details</h3>
              <div className="form">
                <label>
                  Academic year
                  <input value={metaVal("academic_year")} onChange={setMetaField("academic_year")} disabled={!editable} placeholder="2026-27" />
                </label>
                <label>
                  Official page URL
                  <input value={metaVal("source_url")} onChange={setMetaField("source_url")} disabled={!editable} placeholder="https://…" />
                </label>
                <label>
                  Apply URL
                  <input value={metaVal("apply_url")} onChange={setMetaField("apply_url")} disabled={!editable} placeholder="https://…" />
                </label>
              </div>
            </section>

            {editable && (
              <section className="card">
                <h3>Before approval</h3>
                {upload.blockers.length === 0 ? (
                  <p className="good-text">Every field has a human decision.</p>
                ) : (
                  <ul className="blockers">
                    {upload.blockers.map((b) => (
                      <li key={b.key}>
                        <a href={`#field-${b.key}`}>{b.key}</a>: {b.why}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="small muted">Saved decisions count here. {r.unsaved > 0 && <strong>{r.unsaved} unsaved change(s).</strong>}</p>
                <button type="button" className="btn" disabled={r.busy || r.unsaved === 0} onClick={r.actions.save}>
                  Save {r.unsaved || ""} change{r.unsaved === 1 ? "" : "s"}
                </button>
                <button
                  type="button"
                  className="btn btn--good"
                  disabled={r.busy || !canApprove}
                  title={canApprove ? "" : r.unsaved ? "Save your changes first" : "Every field needs a decision first"}
                  onClick={r.actions.approve}
                >
                  Approve and make live
                </button>
              </section>
            )}

            {(editable || upload.status === "extraction_failed") && (
              <section className="card">
                <h3>Reject</h3>
                {!rejecting ? (
                  <button type="button" className="ghost ghost--danger" onClick={() => setRejecting(true)}>Reject this scheme…</button>
                ) : (
                  <div className="form">
                    <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. not an official document" />
                    <div className="row-actions">
                      <button type="button" className="btn btn--danger" disabled={r.busy || reason.trim().length < 3} onClick={() => r.actions.reject(reason.trim())}>
                        Reject
                      </button>
                      <button type="button" className="ghost" onClick={() => setRejecting(false)}>Cancel</button>
                    </div>
                  </div>
                )}
              </section>
            )}

            <section className="card">
              <h3>History</h3>
              <ol className="history">
                {[...(upload.history ?? [])].reverse().map((h, i) => (
                  <li key={i}>
                    <strong>{h.status}</strong> · {h.by} · {when(h.at)}
                    {h.note && <div className="muted small">{h.note}</div>}
                  </li>
                ))}
              </ol>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
