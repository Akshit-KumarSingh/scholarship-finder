// Every upload with its approval + ingestion status, and the safe actions
// for each state. Refreshes by itself while something is processing.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useUploads } from "../../hooks/useUploads.js";
import { StatusChip } from "../../components/admin/StatusChip.jsx";
import { when } from "../../utils/adminLabels.js";
import * as api from "../../api/index.js";

const FILTERS = {
  all: { label: "All", test: () => true },
  in_review: { label: "Needs review", test: (u) => u.status === "in_review" },
  busy: { label: "Processing", test: (u) => ["extracting", "ingesting"].includes(u.status) },
  ingested: { label: "Live", test: (u) => u.status === "ingested" },
  failed: { label: "Failed", test: (u) => u.status.endsWith("_failed") },
  rejected: { label: "Rejected", test: (u) => u.status === "rejected" },
};

export default function SchemesPage() {
  const { uploads, error, act } = useUploads();
  const [params, setParams] = useSearchParams();
  const show = FILTERS[params.get("show")] ? params.get("show") : "all";
  const [actionError, setActionError] = useState(null);

  const run = async (fn) => setActionError(await act(fn));
  const remove = (u) => {
    const live = u.status === "ingested" || u.ingest;
    if (window.confirm(`Delete "${u.name}"?${live ? "\n\nIt is live: it will be removed for students and the chatbot too." : ""}\n\nThis can't be undone.`)) {
      run(() => api.deleteScheme(u.scheme_id));
    }
  };

  const rows = (uploads ?? []).filter(FILTERS[show].test);

  return (
    <>
      <div className="filters">
        {Object.entries(FILTERS).map(([k, f]) => (
          <button key={k} type="button" className={`pill${show === k ? " pill--active" : ""}`} onClick={() => setParams(k === "all" ? {} : { show: k })}>
            {f.label}
            {uploads && <span className="pill__n">{uploads.filter(f.test).length}</span>}
          </button>
        ))}
      </div>
      {(error || actionError) && <div className="error">{error || actionError}</div>}

      {uploads === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="card empty">
          <h2>Nothing here</h2>
          <p>
            {show === "all" ? "No PDFs uploaded yet. " : "No schemes in this state. "}
            <Link to="/admin/upload">Upload a PDF</Link>
          </p>
        </div>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Scheme</th>
                <th>Status</th>
                <th>Review</th>
                <th>Ingestion</th>
                <th>Updated</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.scheme_id}>
                  <td>
                    <Link to={`/admin/schemes/${u.scheme_id}`} className="table__name">{u.name}</Link>
                    <code>{u.scheme_id}</code>
                  </td>
                  <td>
                    <StatusChip status={u.status} />
                    {u.error && <div className="table__err">{u.error}</div>}
                    {u.rejectReason && u.status === "rejected" && <div className="muted small">“{u.rejectReason}”</div>}
                  </td>
                  <td className="small">
                    {u.fields ? (
                      <>
                        {u.fields.reviewed}/{u.fields.total} decided
                        {u.fields.needs_review > 0 && <div className="warn-text">{u.fields.needs_review} need a careful look</div>}
                        {u.fields.not_found > 0 && <div className="muted">{u.fields.not_found} not found by model</div>}
                      </>
                    ) : (
                      "—"
                    )}
                    {u.approvedBy && <div className="muted">approved by {u.approvedBy}</div>}
                  </td>
                  <td className="small">
                    {u.ingest ? (
                      <>
                        {u.ingest.chunks ?? "?"} chunks · embedding{" "}
                        <span className={u.ingest.embedding === "ok" ? "good-text" : "warn-text"}>{u.ingest.embedding ?? "—"}</span>
                        {u.ingest.failedStage && <div className="warn-text">failed at: {u.ingest.failedStage}</div>}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="small muted">{when(u.updatedAt)}</td>
                  <td className="row-actions">
                    {u.status === "in_review" && <Link className="btn btn--small" to={`/admin/schemes/${u.scheme_id}`}>Review</Link>}
                    {u.status === "extraction_failed" && (
                      <button type="button" className="ghost" onClick={() => run(() => api.retryExtraction(u.scheme_id))}>Retry extraction</button>
                    )}
                    {u.status === "ingest_failed" && (
                      <button type="button" className="ghost" onClick={() => run(() => api.retryIngest(u.scheme_id))}>Retry going live</button>
                    )}
                    {!["extracting", "ingesting"].includes(u.status) && (
                      <button type="button" className="ghost ghost--danger" onClick={() => remove(u)}>Delete</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
