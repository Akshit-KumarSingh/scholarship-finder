import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <div className="auth-page">
      <div className="card auth-card">
        <h1>Page not found</h1>
        <Link className="btn" to="/">Go to the scholarship finder</Link>
      </div>
    </div>
  );
}
