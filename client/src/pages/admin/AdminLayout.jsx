import { NavLink, Outlet } from "react-router-dom";
import TopBar from "../../components/layout/TopBar.jsx";
import { useAuth } from "../../hooks/useAuth.js";

const tab = ({ isActive }) => `subtab${isActive ? " subtab--active" : ""}`;

export default function AdminLayout() {
  const { isSuperadmin } = useAuth();
  return (
    <div className="shell">
      <div className="app">
        <TopBar />
        <nav className="subtabs" aria-label="Admin sections">
          <NavLink to="/admin" end className={tab}>Overview</NavLink>
          <NavLink to="/admin/upload" className={tab}>Upload PDF</NavLink>
          <NavLink to="/admin/schemes" className={tab}>Schemes &amp; status</NavLink>
          {isSuperadmin && <NavLink to="/admin/users" className={tab}>Users</NavLink>}
        </nav>
        <Outlet />
      </div>
    </div>
  );
}
