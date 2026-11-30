// Placeholder until Phase 5 (upload, review, ingestion status, users).
import TopBar from "../components/layout/TopBar.jsx";

export default function AdminPage() {
  return (
    <div className="shell">
      <div className="app">
        <TopBar />
        <div className="card empty">
          <h2>Admin dashboard</h2>
          <p>Coming in Phase 5: upload PDFs, review extracted fields, approve, and manage users.</p>
        </div>
      </div>
    </div>
  );
}
