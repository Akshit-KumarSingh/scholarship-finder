// Page routes. Each page is built from the layers:
//   UI (components/, pages/) → Hooks (hooks/) → State (state/) → API (api/)
import { Routes, Route } from "react-router-dom";
import { useWakeServer } from "./hooks/useWakeServer.js";
import RequireAuth from "./components/auth/RequireAuth.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import StudentPage from "./pages/StudentPage.jsx";
import AdminLayout from "./pages/admin/AdminLayout.jsx";
import OverviewPage from "./pages/admin/OverviewPage.jsx";
import UploadPage from "./pages/admin/UploadPage.jsx";
import SchemesPage from "./pages/admin/SchemesPage.jsx";
import ReviewPage from "./pages/admin/ReviewPage.jsx";
import UsersPage from "./pages/admin/UsersPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

export default function App() {
  useWakeServer();

  return (
    <Routes>
      {/* public */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* any logged-in user */}
      <Route path="/" element={<RequireAuth><StudentPage /></RequireAuth>} />

      {/* admin + superadmin */}
      <Route path="/admin" element={<RequireAuth role="admin"><AdminLayout /></RequireAuth>}>
        <Route index element={<OverviewPage />} />
        <Route path="upload" element={<UploadPage />} />
        <Route path="schemes" element={<SchemesPage />} />
        <Route path="schemes/:id" element={<ReviewPage />} />
        {/* superadmin only */}
        <Route path="users" element={<RequireAuth role="superadmin"><UsersPage /></RequireAuth>} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
