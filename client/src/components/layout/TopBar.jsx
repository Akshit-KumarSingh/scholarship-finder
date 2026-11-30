import { Link, NavLink, useNavigate } from "react-router-dom";
import Icon from "../common/Icon.jsx";
import { useAuth } from "../../hooks/useAuth.js";
import { ROLE_LABEL } from "../../utils/roles.js";

// `sections`: show the in-page tabs (only on the student page).
export default function TopBar({ sections = false }) {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <header className="topbar topbar--with-user">
      <Link to="/" className="brand">
        <span className="brand__mark">
          <Icon.Logo />
        </span>
        <span className="brand__name">scholarfind</span>
      </Link>

      {sections ? (
        <nav className="tabs" aria-label="Sections">
          <a href="#details" className="tab tab--active">Eligibility</a>
          <a href="#results" className="tab">Results</a>
          <a href="#ask" className="tab">Ask</a>
        </nav>
      ) : (
        <nav className="tabs" aria-label="Pages">
          <NavLink to="/" end className={({ isActive }) => `tab${isActive ? " tab--active" : ""}`}>Finder</NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={({ isActive }) => `tab${isActive ? " tab--active" : ""}`}>Admin</NavLink>
          )}
        </nav>
      )}

      {user && (
        <div className="userbox">
          {isAdmin && sections && (
            <Link to="/admin" className="ghost userbox__admin">Admin dashboard</Link>
          )}
          <span className="userbox__name" title={user.email}>{user.name}</span>
          <span className={`role-chip role-chip--${user.role}`}>{ROLE_LABEL[user.role] ?? user.role}</span>
          <button type="button" className="ghost" onClick={onLogout}>Log out</button>
        </div>
      )}
    </header>
  );
}
