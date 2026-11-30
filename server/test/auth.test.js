/**
 * Login, roles and admin-route protection. Runs the real Express app on a
 * random port with an in-memory user store (no MongoDB, no LLM).
 *   node --test test/auth.test.js
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// Must be set before the app's config is imported. The bogus Mongo URI makes
// sure no test can ever touch a real database.
process.env.JWT_SECRET = "test-secret-".padEnd(48, "x");
process.env.MONGODB_URI = "mongodb://127.0.0.1:1/never-used";
process.env.LLM_API_KEY = "unused";
process.env.SESSION_HOURS = "1";

const { createApp } = await import("../app.js");
const { makeUserStore } = await import("../lib/users.js");
const { hashPassword } = await import("../lib/auth/password.js");
const { COOKIE_NAME } = await import("../lib/auth/tokens.js");
const { fakeCollection } = await import("./helpers/fakeCollection.js");
const jwt = (await import("jsonwebtoken")).default;

let server, base, store, col;

async function start(limits) {
  const c = fakeCollection();
  const s = makeUserStore(async () => c);
  await s.ensureIndexes();
  const srv = createApp({ userStore: s, limits }).listen(0);
  await new Promise((r) => srv.once("listening", r));
  return { srv, s, c, url: `http://127.0.0.1:${srv.address().port}` };
}

before(async () => {
  ({ srv: server, s: store, c: col, url: base } = await start({ loginLimit: 1000, registerLimit: 1000 }));
});
after(() => server.close());

/** fetch + JSON + the session cookie, if one was set. */
async function call(method, path, { body, cookie, url = base } = {}) {
  const res = await fetch(url + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const m = setCookie.match(new RegExp(`${COOKIE_NAME}=([^;]*)`));
  return { status: res.status, json: await res.json().catch(() => null), cookie: m?.[1], setCookie };
}

let n = 0;
const fresh = () => `student${++n}@example.com`;
const register = (email = fresh(), extra = {}) =>
  call("POST", "/api/auth/register", { body: { name: "Asha", email, password: "correct horse", ...extra } });

async function makeSuperadmin() {
  const email = fresh();
  await store.create({ name: "Boss", email, passwordHash: await hashPassword("super secret 1"), role: "superadmin" });
  const r = await call("POST", "/api/auth/login", { body: { email, password: "super secret 1" } });
  return { cookie: r.cookie, user: r.json.user };
}

/* ---------------- Registration ---------------- */

test("register creates a viewer, sets an HTTP-only cookie, never returns the hash", async () => {
  const r = await register();
  assert.equal(r.status, 201);
  assert.equal(r.json.user.role, "viewer");
  assert.equal(r.json.user.passwordHash, undefined);
  assert.ok(r.cookie, "a session cookie is set");
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Lax/i);
  const stored = col.docs().find((d) => d.email === r.json.user.email);
  assert.notEqual(stored.passwordHash, "correct horse", "password is hashed");
  assert.match(stored.passwordHash, /^\$2[aby]\$12\$/, "bcrypt, cost 12");
});

test('register with role: "admin" (or superadmin) still makes a viewer', async () => {
  for (const role of ["admin", "superadmin"]) {
    const r = await register(fresh(), { role, tokenVersion: 99 });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.role, "viewer");
    assert.equal(col.docs().find((d) => d.email === r.json.user.email).tokenVersion, 0);
  }
});

test("duplicate email is refused, ignoring upper/lower case", async () => {
  const email = fresh();
  assert.equal((await register(email)).status, 201);
  const again = await register(email.toUpperCase());
  assert.equal(again.status, 409);
  assert.equal(again.json.code, "duplicate");
});

test("bad register input gets 400 with a readable message", async () => {
  const short = await register(fresh(), { password: "short" });
  assert.equal(short.status, 400);
  assert.match(short.json.error, /at least 8/);
  const badEmail = await register("not-an-email");
  assert.equal(badEmail.status, 400);
  assert.match(badEmail.json.error, /email/);
  const tooLong = await register(fresh(), { password: "x".repeat(73) });
  assert.equal(tooLong.status, 400);
});

/* ---------------- Login / tokens ---------------- */

test("login: wrong password and unknown email get the same 401 message", async () => {
  const email = fresh();
  await register(email);
  const wrongPw = await call("POST", "/api/auth/login", { body: { email, password: "nope nope" } });
  const noUser = await call("POST", "/api/auth/login", { body: { email: fresh(), password: "nope nope" } });
  assert.equal(wrongPw.status, 401);
  assert.equal(noUser.status, 401);
  assert.equal(wrongPw.json.error, noUser.json.error);
  assert.equal(wrongPw.cookie, undefined);
  const ok = await call("POST", "/api/auth/login", { body: { email: email.toUpperCase(), password: "correct horse" } });
  assert.equal(ok.status, 200);
  assert.ok(ok.cookie);
});

test("/me: missing, garbage, wrong-secret and expired tokens are all 401 with a reason", async () => {
  const r = await register();
  const id = col.docs().find((d) => d.email === r.json.user.email)._id;

  assert.equal((await call("GET", "/api/auth/me")).json.code, "not_logged_in");
  assert.equal((await call("GET", "/api/auth/me", { cookie: "garbage" })).json.code, "invalid");

  const forged = jwt.sign({ ver: 0 }, "some-other-secret-".padEnd(40, "y"), { subject: String(id) });
  assert.equal((await call("GET", "/api/auth/me", { cookie: forged })).json.code, "invalid");

  const expired = jwt.sign({ ver: 0 }, process.env.JWT_SECRET, { subject: String(id), expiresIn: -10 });
  const e = await call("GET", "/api/auth/me", { cookie: expired });
  assert.equal(e.status, 401);
  assert.equal(e.json.code, "expired");

  const good = await call("GET", "/api/auth/me", { cookie: r.cookie });
  assert.equal(good.status, 200);
  assert.equal(good.json.user.email, r.json.user.email);
});

test("a role written into the token is ignored: the role comes from the database", async () => {
  const r = await register();
  const id = col.docs().find((d) => d.email === r.json.user.email)._id;
  const sneaky = jwt.sign({ ver: 0, role: "superadmin" }, process.env.JWT_SECRET, { subject: String(id) });
  assert.equal((await call("GET", "/api/admin/users", { cookie: sneaky })).status, 403);
});

test("logout clears the cookie and the old token stops working", async () => {
  const r = await register();
  const out = await call("POST", "/api/auth/logout", { cookie: r.cookie });
  assert.equal(out.status, 200);
  assert.match(out.setCookie, new RegExp(`${COOKIE_NAME}=;`));
  const after = await call("GET", "/api/auth/me", { cookie: r.cookie });
  assert.equal(after.status, 401);
  assert.equal(after.json.code, "revoked");
  // logout without a cookie is harmless
  assert.equal((await call("POST", "/api/auth/logout")).status, 200);
});

/* ---------------- Admin protection ---------------- */

test("viewer gets 403 on admin routes; no login gets 401", async () => {
  const v = await register();
  assert.equal((await call("GET", "/api/admin/users", { cookie: v.cookie })).status, 403);
  assert.equal((await call("PATCH", `/api/admin/users/${v.json.user.id}/role`, { cookie: v.cookie, body: { role: "admin" } })).status, 403);
  assert.equal((await call("GET", "/api/admin/users")).status, 401);
});

test("superadmin can list users (without password hashes)", async () => {
  const boss = await makeSuperadmin();
  const r = await call("GET", "/api/admin/users", { cookie: boss.cookie });
  assert.equal(r.status, 200);
  assert.ok(r.json.users.length > 0);
  assert.ok(r.json.users.every((u) => u.passwordHash === undefined && u.role));
});

test("promote viewer → admin: their old token is revoked, new login has the new role, admin still can't manage users", async () => {
  const boss = await makeSuperadmin();
  const email = fresh();
  const v = await register(email);
  const p = await call("PATCH", `/api/admin/users/${v.json.user.id}/role`, { cookie: boss.cookie, body: { role: "admin" } });
  assert.equal(p.status, 200);
  assert.equal(p.json.user.role, "admin");

  assert.equal((await call("GET", "/api/auth/me", { cookie: v.cookie })).json.code, "revoked");
  const again = await call("POST", "/api/auth/login", { body: { email, password: "correct horse" } });
  assert.equal(again.json.user.role, "admin");
  assert.equal((await call("GET", "/api/admin/users", { cookie: again.cookie })).status, 403, "user management is superadmin-only");

  const hist = col.docs().find((d) => d.email === email).roleHistory;
  assert.equal(hist.length, 1);
  assert.deepEqual([hist[0].from, hist[0].to, hist[0].by], ["viewer", "admin", boss.user.email]);
});

test("demoting an admin revokes their access on the next request", async () => {
  const boss = await makeSuperadmin();
  const email = fresh();
  const v = await register(email);
  await call("PATCH", `/api/admin/users/${v.json.user.id}/role`, { cookie: boss.cookie, body: { role: "admin" } });
  const adminLogin = await call("POST", "/api/auth/login", { body: { email, password: "correct horse" } });
  await call("PATCH", `/api/admin/users/${v.json.user.id}/role`, { cookie: boss.cookie, body: { role: "viewer" } });
  assert.equal((await call("GET", "/api/auth/me", { cookie: adminLogin.cookie })).status, 401);
});

test("role change: own role, bad role, unknown id", async () => {
  const boss = await makeSuperadmin();
  const self = await call("PATCH", `/api/admin/users/${boss.user.id}/role`, { cookie: boss.cookie, body: { role: "viewer" } });
  assert.equal(self.status, 400);
  assert.equal(self.json.code, "self");
  const v = await register();
  assert.equal((await call("PATCH", `/api/admin/users/${v.json.user.id}/role`, { cookie: boss.cookie, body: { role: "god" } })).status, 400);
  assert.equal((await call("PATCH", "/api/admin/users/not-an-id/role", { cookie: boss.cookie, body: { role: "admin" } })).status, 404);
  assert.equal((await call("PATCH", "/api/admin/users/656565656565656565656565/role", { cookie: boss.cookie, body: { role: "admin" } })).status, 404);
});

test("one superadmin can demote another while two exist", async () => {
  const a = await makeSuperadmin();
  const b = await makeSuperadmin();
  const r = await call("PATCH", `/api/admin/users/${b.user.id}/role`, { cookie: a.cookie, body: { role: "admin" } });
  assert.equal(r.status, 200);
});

test("the last superadmin can't be demoted (store level; the race the API can't reach directly)", async () => {
  const c = fakeCollection();
  const s = makeUserStore(async () => c);
  const only = await s.create({ name: "Only", email: "only@x.com", passwordHash: "h", role: "superadmin" });
  const other = await s.create({ name: "Other", email: "other@x.com", passwordHash: "h", role: "admin" });
  await assert.rejects(() => s.setRole(only._id, "viewer", other), { code: "last_superadmin" });
  const after = await s.findById(only._id);
  assert.equal(after.role, "superadmin", "rolled back");
  assert.equal(after.roleHistory.length, 0, "no history entry left behind");
});

/* ---------------- Misc ---------------- */

test("login is rate-limited", async () => {
  const t = await start({ loginLimit: 3, registerLimit: 3 });
  try {
    const body = { email: "x@example.com", password: "whatever1" };
    for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/auth/login", { body, url: t.url })).status, 401);
    const blocked = await call("POST", "/api/auth/login", { body, url: t.url });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.code, "rate_limited");
  } finally {
    t.srv.close();
  }
});

test("bad JSON → 400, unknown /api path → 404", async () => {
  assert.equal((await call("POST", "/api/auth/login", { body: "{oops" })).status, 400);
  assert.equal((await call("GET", "/api/nope")).status, 404);
});

test("student features need a login; health check stays public", async () => {
  for (const [m, p] of [["GET", "/api/schemes"], ["POST", "/api/eligibility"], ["POST", "/api/chat"]]) {
    const r = await call(m, p, { body: m === "POST" ? {} : undefined });
    assert.equal(r.status, 401, `${m} ${p}`);
    assert.equal(r.json.code, "not_logged_in");
  }
  assert.equal((await call("GET", "/api/health")).status, 200);
});

test("a logged-in viewer gets past the login check on student routes", async () => {
  const v = await register();
  // Empty body → 400 from input validation, which runs AFTER the login check.
  const r = await call("POST", "/api/eligibility", { cookie: v.cookie, body: {} });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /income|category/);
});
