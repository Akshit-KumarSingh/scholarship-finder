import { Link } from "react-router-dom";
import Icon from "../common/Icon.jsx";

// Shared frame for the login and sign-up pages.
export default function AuthCard({ title, subtitle, error, children, footer }) {
  return (
    <div className="auth-page">
      <div className="card auth-card">
        <Link to="/" className="brand auth-brand">
          <span className="brand__mark">
            <Icon.Logo />
          </span>
          <span className="brand__name">scholarfind</span>
        </Link>
        <h1>{title}</h1>
        {subtitle && <p className="auth-sub">{subtitle}</p>}
        {error && <div className="error" role="alert">{error}</div>}
        {children}
        {footer && <p className="auth-foot">{footer}</p>}
      </div>
    </div>
  );
}
