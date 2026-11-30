import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../../api/index.js";

function Stat({ label, value, tone, to }) {
  const body = (
    <>
      <span className="stat__value">{value ?? "–"}</span>
      <span className="stat__label">{label}</span>
    </>
  );
  return to ? (
    <Link to={to} className={`card stat stat--${tone ?? "plain"}`}>{body}</Link>
  ) : (
    <div className={`card stat stat--${tone ?? "plain"}`}>{body}</div>
  );
}

export default function OverviewPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.getOverview().then(setData).catch((e) => setError(e.message));
  }, []);

  const by = data?.uploads.byStatus ?? {};
  return (
    <>
      <div className="titlebar">
        <div>
          <h1>Admin dashboard</h1>
          <p>Upload official scheme PDFs, check what was extracted, and put verified schemes live.</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}

      <h2 className="section-title">Live for students</h2>
      <div className="stats">
        <Stat label="Total schemes" value={data?.schemes.total} />
        <Stat label="Verified" value={data?.schemes.verified} tone="good" />
        <Stat label="Not yet verified" value={data?.schemes.unverified} tone="warn" />
        <Stat label="Added through uploads" value={data?.schemes.from_uploads} />
      </div>

      <h2 className="section-title">Uploads</h2>
      <div className="stats">
        <Stat label="Waiting for review" value={by.in_review} tone="warn" to="/admin/schemes?show=in_review" />
        <Stat label="Processing" value={data && (by.extracting ?? 0) + (by.ingesting ?? 0)} tone="busy" to="/admin/schemes?show=busy" />
        <Stat label="Live (ingested)" value={by.ingested} tone="good" to="/admin/schemes?show=ingested" />
        <Stat label="Failed" value={data && (by.extraction_failed ?? 0) + (by.ingest_failed ?? 0)} tone="bad" to="/admin/schemes?show=failed" />
        <Stat label="Rejected" value={by.rejected} to="/admin/schemes?show=rejected" />
      </div>

      <div className="card empty">
        <h2>How a new scheme goes live</h2>
        <p>
          <strong>Upload PDF</strong> → the text is read and the AI fills in every field with a quote from the PDF →{" "}
          <strong>you review</strong> each field (approve, correct, or confirm it's not in the PDF) → <strong>Approve</strong> →
          it's chunked, embedded and added for students and the chatbot. Nothing goes live without a person's approval.
        </p>
        <Link className="btn" to="/admin/upload">Upload a PDF</Link>
      </div>
    </>
  );
}
