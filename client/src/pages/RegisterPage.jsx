import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import AuthCard from "../components/auth/AuthCard.jsx";

// Everyone who signs up is a student (viewer). There is no role choice here,
// and the server ignores any role sent to it anyway.
export default function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (user) return <Navigate to="/" replace />;

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    if (form.password !== form.confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      await register(form.name, form.email, form.password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Create an account"
      subtitle="Free for students. Takes 30 seconds."
      error={error}
      footer={<>Already have an account? <Link to="/login">Log in</Link></>}
    >
      <form className="form" onSubmit={onSubmit}>
        <label>
          Your name
          <input autoComplete="name" value={form.name} onChange={set("name")} required maxLength={80} />
        </label>
        <label>
          Email
          <input type="email" autoComplete="email" value={form.email} onChange={set("email")} required />
        </label>
        <label>
          Password
          <input type="password" autoComplete="new-password" value={form.password} onChange={set("password")} required minLength={8} />
          <span className="hint">At least 8 characters.</span>
        </label>
        <label>
          Type the password again
          <input type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} required />
        </label>
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthCard>
  );
}
