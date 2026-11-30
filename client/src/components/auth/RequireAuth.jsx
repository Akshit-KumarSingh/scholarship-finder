// Route guard. Only decides what to SHOW: the server still checks every
// request, so hiding a page is never the protection itself.
import { Navigate, useLocation, Link } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth.js";
import { hasRole } from "../../utils/roles.js";

export default function RequireAuth({ role = "viewer", children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <div className="center-note">Loading…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!hasRole(user, role)) {
    return (
      <div className="auth-page">
        <div className="card auth-card">
          <h1>No access</h1>
          <p className="auth-sub">This page is for {role === "superadmin" ? "superadmins" : "admins"} only.</p>
          <Link className="btn" to="/">Go to the scholarship finder</Link>
        </div>
      </div>
    );
  }
  return children;
}
