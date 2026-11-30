// Superadmin only (the server refuses everyone else with 403).
import { useUsers } from "../../hooks/useUsers.js";
import { useAuth } from "../../hooks/useAuth.js";
import { ROLE_LABEL } from "../../utils/roles.js";
import { when } from "../../utils/adminLabels.js";

export default function UsersPage() {
  const { user: me } = useAuth();
  const { users, error, busyId, changeRole } = useUsers();

  function onChange(u, role) {
    const msg =
      role === "viewer"
        ? `Make ${u.email} a Student? They lose admin access immediately.`
        : `Make ${u.email} ${ROLE_LABEL[role]}? ${role === "superadmin" ? "They will be able to change everyone's role." : "They will be able to upload, review and approve schemes."}`;
    if (window.confirm(msg)) changeRole(u.id, role);
  }

  return (
    <>
      <p className="muted">
        Changing a role logs that person out everywhere, so the new role applies at once. You can't change your own role, and the last
        superadmin can't be demoted.
      </p>
      {error && <div className="error">{error}</div>}
      {users === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id}>
                    <td>{u.name}{self && <span className="muted"> (you)</span>}</td>
                    <td>{u.email}</td>
                    <td>
                      <select
                        aria-label={`Role for ${u.email}`}
                        value={u.role}
                        disabled={self || busyId === u.id}
                        onChange={(e) => onChange(u, e.target.value)}
                      >
                        <option value="viewer">Student</option>
                        <option value="admin">Admin</option>
                        <option value="superadmin">Superadmin</option>
                      </select>
                    </td>
                    <td className="small muted">{when(u.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
