/**
 * The `users` collection.
 *
 *   { _id, email (lowercase, unique), name, passwordHash, role,
 *     tokenVersion, createdAt, roleHistory: [{ from, to, by, at }] }
 *
 * makeUserStore takes a function that returns the collection, so tests can
 * pass an in-memory fake and the real app passes MongoDB.
 */
import { ObjectId } from "mongodb";
import { ROLES } from "./auth/roles.js";

export class UserError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** What the browser is allowed to see. Never the password hash. */
export const publicUser = (u) =>
  u && { id: String(u._id), email: u.email, name: u.name, role: u.role, createdAt: u.createdAt };

const toId = (id) => {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
};

export function makeUserStore(getCol) {
  return {
    async ensureIndexes() {
      await (await getCol()).createIndex({ email: 1 }, { unique: true });
    },

    /** Role defaults to viewer. Only the setup script passes another role. */
    async create({ email, name, passwordHash, role = "viewer" }) {
      if (!ROLES.includes(role)) throw new UserError("bad_role", `Unknown role ${role}`, 400);
      const doc = {
        email: email.trim().toLowerCase(),
        name: name.trim(),
        passwordHash,
        role,
        tokenVersion: 0,
        createdAt: new Date(),
        roleHistory: [],
      };
      try {
        const r = await (await getCol()).insertOne(doc);
        return { ...doc, _id: r.insertedId };
      } catch (e) {
        if (e.code === 11000) throw new UserError("duplicate", "An account with this email already exists", 409);
        throw e;
      }
    },

    async findByEmail(email) {
      return (await getCol()).findOne({ email: String(email).trim().toLowerCase() });
    },

    async findById(id) {
      const _id = toId(id);
      return _id ? (await getCol()).findOne({ _id }) : null;
    },

    async list() {
      const rows = await (await getCol()).find({}).sort({ createdAt: 1 }).toArray();
      return rows.map(publicUser);
    },

    async countRole(role) {
      return (await getCol()).countDocuments({ role });
    },

    /** Logs the user out everywhere: every token issued before now stops working. */
    async bumpTokenVersion(id) {
      const _id = toId(id);
      if (_id) await (await getCol()).updateOne({ _id }, { $inc: { tokenVersion: 1 } });
    },

    /**
     * Change someone's role. Rules:
     *  - nobody changes their own role (can't lock yourself out by mistake);
     *  - the last superadmin can't be demoted.
     * The target's old tokens stop working, so a demoted admin loses access
     * on their very next request.
     */
    async setRole(targetId, newRole, actor) {
      if (!ROLES.includes(newRole)) throw new UserError("bad_role", `role must be one of ${ROLES.join(", ")}`, 400);
      const col = await getCol();
      const _id = toId(targetId);
      const target = _id && (await col.findOne({ _id }));
      if (!target) throw new UserError("not_found", "User not found", 404);
      if (String(target._id) === String(actor._id)) {
        throw new UserError("self", "You can't change your own role. Ask another superadmin.", 400);
      }
      if (target.role === newRole) return publicUser(target);

      const change = { from: target.role, to: newRole, by: actor.email, at: new Date() };
      // Only update if the role is still what we read (two superadmins clicking at once).
      const r = await col.updateOne(
        { _id, role: target.role },
        { $set: { role: newRole }, $inc: { tokenVersion: 1 }, $push: { roleHistory: change } },
      );
      if (r.matchedCount === 0) throw new UserError("conflict", "This user's role just changed. Refresh and try again.", 409);

      // Check AFTER writing, and undo if this removed the last superadmin.
      // (Checking before isn't enough: two superadmins demoting each other at
      // the same moment would both pass a before-check.)
      if (target.role === "superadmin" && (await col.countDocuments({ role: "superadmin" })) === 0) {
        await col.updateOne(
          { _id },
          { $set: { role: "superadmin" }, $pull: { roleHistory: { at: change.at } } },
        );
        throw new UserError("last_superadmin", "This is the last superadmin, so they can't be demoted.", 409);
      }
      return publicUser({ ...target, role: newRole });
    },
  };
}
