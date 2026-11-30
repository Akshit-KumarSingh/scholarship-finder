/**
 * Phase 3: human review → approve → finalize → chunk → embed → live,
 * one scheme at a time, without touching the others.
 * Real Express app, real extraction/verification/finalize/chunk code.
 * Fakes: MongoDB collections, PDF storage, LLM and the embedding provider.
 *   node --test test/review-ingest.test.js
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.JWT_SECRET = "test-secret-".padEnd(48, "x");
process.env.MONGODB_URI = "mongodb://127.0.0.1:1/never-used";
process.env.LLM_API_KEY = "unused";

const { createApp } = await import("../app.js");
const { makeUserStore } = await import("../lib/users.js");
const { makeUploadStore, STATUS } = await import("../lib/uploads.js");
const { makeExtractionQueue } = await import("../lib/extractionJobs.js");
const { makeIngestionQueue } = await import("../lib/ingestionJobs.js");
const { findIdCollisions, bulkReloadFilters } = await import("../lib/ingestOne.js");
const { evaluateSchemes } = await import("../lib/tools.js");
const { chunkScheme } = await import("../lib/chunk.js");
const { hashPassword } = await import("../lib/auth/password.js");
const { COOKIE_NAME } = await import("../lib/auth/tokens.js");
const { fakeCollection } = await import("./helpers/fakeCollection.js");

const PDF = readFileSync(new URL("./fixtures/sample-scheme.pdf", import.meta.url));
const REAL = JSON.parse(readFileSync(new URL("../data/schemes.json", import.meta.url), "utf8"));
const CSS = REAL.find((s) => s.id === "css-ug"); // a real, verified, file-based scheme

const Q = {
  name: "Demo Post Matric Scholarship (TEST FIXTURE, NOT A REAL SCHEME)",
  income: "The annual family income of the applicant should not exceed Rs. 2.5 lakh.",
  documents: "Applicants must upload the caste certificate, income certificate, last mark sheet and Aadhaar card.",
};
const f = (value, page, text) => ({ value, evidence: page ? [{ page, text }] : [] });
const LLM = {
  fields: {
    name: f("Demo Post Matric Scholarship", 1, Q.name),
    authority: f(null), state: f(null), benefit_amount: f(null), deadline: f(null),
    "eligibility.income_max": f(250000, 2, Q.income),
    "eligibility.categories": f(null), "eligibility.course_levels": f(null),
    "eligibility.year_of_study": f(null), "eligibility.gender": f(null),
    "eligibility.min_marks_pct": f(75, 2, Q.income),
    "eligibility.min_board_percentile": f(null), "eligibility.requires_disability": f(null),
    "eligibility.domicile_required": f(null),
    "sections.eligibility": f(Q.income, 2, Q.income),
    "sections.benefits": f(null),
    "sections.documents": f(Q.documents, 3, Q.documents),
    "sections.process": f(null),
  },
};

// What a careful human reviewer decides for each field of the fixture.
const HUMAN = [
  { key: "name", decision: "approve" },
  { key: "authority", decision: "correct", value: "Department of Social Welfare, Government of Uttar Pradesh" },
  { key: "state", decision: "correct", value: "UP" },
  { key: "benefit_amount", decision: "correct", value: "Rs 12,000 per year" },
  { key: "deadline", decision: "correct", value: "2026-10-31" },
  { key: "eligibility.income_max", decision: "approve" },
  { key: "eligibility.categories", decision: "correct", value: ["SC", "ST"] },
  { key: "eligibility.course_levels", decision: "correct", value: ["UG"] },
  { key: "eligibility.year_of_study", decision: "not_found" },
  { key: "eligibility.gender", decision: "not_found" },
  { key: "eligibility.min_marks_pct", decision: "correct", value: 60, note: "model said 75; PDF page 2 says 60" },
  { key: "eligibility.min_board_percentile", decision: "not_found" },
  { key: "eligibility.requires_disability", decision: "not_found" },
  { key: "eligibility.domicile_required", decision: "correct", value: true },
  { key: "sections.eligibility", decision: "approve" },
  { key: "sections.benefits", decision: "correct", value: "The scheme provides an annual scholarship of Rs. 12,000 to eligible students pursuing undergraduate courses." },
  { key: "sections.documents", decision: "approve" },
  { key: "sections.process", decision: "correct", value: "Apply online through the state scholarship portal before the last date." },
];

let embedMode = "ok"; // "fail" simulates the embedding provider being down
let embedCalls = 0;
const fakeEmbed = async (texts) => {
  embedCalls++;
  if (embedMode === "fail") throw new Error("embedding service unavailable");
  return texts.map((t) => [t.length % 7, 1, 0, 0]);
};

let server, base, users, schemesCol, chunksCol, files, exq, inq, liveChanges = 0;

before(async () => {
  const userCol = fakeCollection();
  users = makeUserStore(async () => userCol);
  await users.ensureIndexes();
  const uploadCol = fakeCollection();
  const uploadStore = makeUploadStore(async () => uploadCol);
  await uploadStore.ensureIndexes();
  schemesCol = fakeCollection();
  chunksCol = fakeCollection();

  // Existing live data, loaded the old way (npm run ingest): must stay intact.
  await schemesCol.insertOne(structuredClone(CSS));
  for (const c of chunkScheme(CSS)) await chunksCol.insertOne({ ...c, embedding: [1, 1, 1, 1] });

  files = new Map();
  let id = 1;
  const pdfStorage = {
    save: async (b) => { const k = String(id++).padStart(24, "0"); files.set(k, Buffer.from(b)); return k; },
    read: async (k) => files.get(k),
    remove: async (k) => { files.delete(k); },
  };
  exq = makeExtractionQueue({ uploadStore, pdfStorage, callLlm: async () => JSON.stringify(LLM) });
  inq = makeIngestionQueue({
    uploadStore,
    schemesCol: async () => schemesCol,
    chunksCol: async () => chunksCol,
    embed: fakeEmbed,
    provider: "fake",
    onChange: () => liveChanges++,
  });
  server = createApp({
    userStore: users,
    admin: {
      uploadStore, pdfStorage, extractionQueue: exq, ingestionQueue: inq,
      liveSchemeExists: async (i) => Boolean(await schemesCol.findOne({ id: i })),
      liveCollections: async () => ({ schemesCol, chunksCol }),
      onLiveChange: () => liveChanges++,
    },
  }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

let n = 0;
async function login(role) {
  const email = `${role}${++n}@example.com`;
  await users.create({ name: role, email, passwordHash: await hashPassword("password123"), role });
  const res = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password123" }) });
  return { cookie: res.headers.get("set-cookie").match(new RegExp(`${COOKIE_NAME}=([^;]*)`))[1], email };
}
async function call(method, path, who, body) {
  const headers = who ? { Cookie: `${COOKIE_NAME}=${who.cookie}` } : {};
  let payload = body;
  if (body && !(body instanceof FormData)) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch(base + path, { method, headers, body: payload });
  return { status: res.status, json: await res.json().catch(() => null) };
}
let salt = 0;
async function uploadAndExtract(who, schemeId) {
  const fd = new FormData();
  fd.append("pdf", new Blob([Buffer.concat([PDF, Buffer.from(`\n%${++salt}\n`)])]), "scheme.pdf");
  fd.append("name", "Demo Post Matric");
  fd.append("scheme_id", schemeId);
  const r = await call("POST", "/api/admin/schemes/upload", who, fd);
  assert.equal(r.status, 202, JSON.stringify(r.json));
  await exq.idle();
  return (await call("GET", `/api/admin/schemes/${schemeId}`, who)).json.upload;
}
const review = (who, id, rev, decisions, meta) => call("PUT", `/api/admin/schemes/${id}/review`, who, { rev, decisions, ...(meta ? { meta } : {}) });
async function reviewEverything(who, id) {
  const u = (await call("GET", `/api/admin/schemes/${id}`, who)).json.upload;
  const r = await review(who, id, u.rev, HUMAN, { academic_year: "2026-27", apply_url: "https://scholarship.up.gov.in" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.upload;
}
const snapshot = () => ({
  css: JSON.stringify(schemesCol.docs().find((d) => d.id === "css-ug")),
  cssChunks: chunksCol.docs().filter((c) => c.scheme_id === "css-ug").length,
});

let admin, viewer;
before(async () => {
  admin = await login("admin");
  viewer = await login("viewer");
});

/* ---------------- Review ---------------- */

test("viewers can't review, approve, reject, ingest, reopen or see the overview", async () => {
  await uploadAndExtract(admin, "guarded");
  for (const [m, p, b] of [
    ["PUT", "/api/admin/schemes/guarded/review", { rev: 0, decisions: [] }],
    ["POST", "/api/admin/schemes/guarded/approve"],
    ["POST", "/api/admin/schemes/guarded/reject", { reason: "nope" }],
    ["POST", "/api/admin/schemes/guarded/ingest"],
    ["POST", "/api/admin/schemes/guarded/reopen"],
    ["GET", "/api/admin/overview"],
  ]) assert.equal((await call(m, p, viewer, b)).status, 403, `${m} ${p}`);
});

test("GET shows what still blocks approval, and the field list for the review screen", async () => {
  const u = await uploadAndExtract(admin, "blocked");
  assert.equal(u.blockers.length, 19, "18 unreviewed fields + missing academic_year");
  assert.ok(u.blockers.some((b) => b.key === "academic_year"));
  assert.equal(u.fieldSpecs.length, 18);
  assert.ok(u.fieldSpecs.find((s) => s.key === "name").required);
  assert.equal(u.record, undefined);
});

test("approving straight after extraction is refused: the model's output alone is never enough", async () => {
  const r = await call("POST", "/api/admin/schemes/blocked/approve", admin);
  assert.equal(r.status, 400);
  assert.equal(r.json.code, "not_ready");
  assert.equal(r.json.blockers.length, 19);
  assert.equal(schemesCol.docs().some((d) => d.id === "blocked"), false);
});

test("a review save is all-or-nothing: one bad value and nothing is saved", async () => {
  const u = await uploadAndExtract(admin, "allornothing");
  const r = await review(admin, "allornothing", u.rev, [
    { key: "name", decision: "approve" },
    { key: "eligibility.income_max", decision: "correct", value: "a lot" },
    { key: "authority", decision: "not_found" }, // required: can't be "not in PDF"
    { key: "made.up", decision: "approve" },
  ]);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.errors.map((e) => e.key), ["eligibility.income_max", "authority", "made.up"]);
  const after = (await call("GET", "/api/admin/schemes/allornothing", admin)).json.upload;
  assert.equal(after.review.fields.name.review, null, "the valid 'approve' wasn't saved either");
  assert.equal(after.rev, u.rev);
});

test("each decision records who and when, keeps the model's value, and keeps history", async () => {
  const u = await uploadAndExtract(admin, "audit");
  let r = await review(admin, "audit", u.rev, [{ key: "eligibility.min_marks_pct", decision: "correct", value: 60, note: "PDF says 60" }]);
  assert.equal(r.status, 200);
  let fld = r.json.upload.review.fields["eligibility.min_marks_pct"];
  assert.equal(fld.value, 60);
  assert.equal(fld.llm_value, 75, "original model value kept");
  assert.equal(fld.review.by, admin.email);
  assert.ok(fld.review.at);
  r = await review(admin, "audit", r.json.upload.rev, [{ key: "eligibility.min_marks_pct", decision: "correct", value: 65 }]);
  fld = r.json.upload.review.fields["eligibility.min_marks_pct"];
  assert.equal(fld.history.length, 1, "the earlier decision is kept");
  assert.equal(fld.history[0].note, "PDF says 60");
});

test("two admins editing at once: the stale save gets 409 instead of overwriting", async () => {
  const u = await uploadAndExtract(admin, "race");
  assert.equal((await review(admin, "race", u.rev, [{ key: "name", decision: "approve" }])).status, 200);
  const stale = await review(admin, "race", u.rev, [{ key: "name", decision: "correct", value: "Other" }]);
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "stale");
});

/* ---------------- Reject ---------------- */

test("reject needs a reason, is recorded, and a rejected scheme can't be approved or edited", async () => {
  await uploadAndExtract(admin, "nope");
  assert.equal((await call("POST", "/api/admin/schemes/nope/reject", admin, {})).status, 400);
  const r = await call("POST", "/api/admin/schemes/nope/reject", admin, { reason: "Not an official document" });
  assert.equal(r.status, 200);
  assert.equal(r.json.upload.status, STATUS.REJECTED);
  assert.equal(r.json.upload.rejectReason, "Not an official document");
  assert.equal(r.json.upload.history.at(-1).by, admin.email);
  assert.equal((await call("POST", "/api/admin/schemes/nope/approve", admin)).status, 409);
  assert.equal((await review(admin, "nope", r.json.upload.rev, [])).status, 409);
});

/* ---------------- Approve → ingest ---------------- */

test("full flow: review every field → approve → ingested; existing schemes untouched", async () => {
  const before = snapshot();
  const changesBefore = liveChanges;
  await uploadAndExtract(admin, "demo-pms");
  const reviewed = await reviewEverything(admin, "demo-pms");
  assert.deepEqual(reviewed.blockers, []);

  const ap = await call("POST", "/api/admin/schemes/demo-pms/approve", admin);
  assert.equal(ap.status, 202);
  assert.equal(ap.json.upload.status, STATUS.INGESTING);
  assert.equal(ap.json.upload.approvedBy, admin.email);
  await inq.idle();

  const u = (await call("GET", "/api/admin/schemes/demo-pms", admin)).json.upload;
  assert.equal(u.status, STATUS.INGESTED);
  assert.equal(u.ingest.embedding, "ok");

  // schemes collection: the finalized, verified record
  const live = schemesCol.docs().find((d) => d.id === "demo-pms");
  assert.equal(live.verified, true);
  assert.equal(live.origin, "admin_upload");
  assert.equal(live.eligibility.min_marks_pct, 60, "the human's correction, not the model's 75");
  assert.equal(live.academic_year, "2026-27");
  assert.deepEqual(live.verification.reviewed_by, [admin.email]);
  assert.equal(live.verification.review_file, "scheme_uploads/demo-pms");

  // chunks collection: exactly the chunks chunkScheme() makes, all embedded
  const mine = chunksCol.docs().filter((c) => c.scheme_id === "demo-pms");
  assert.equal(mine.length, chunkScheme(live).length);
  assert.equal(u.ingest.chunks, mine.length);
  assert.ok(mine.every((c) => c.embedding.length === 4 && c.section && c.text));
  assert.ok(mine.some((c) => c.section === "documents"), "section tags kept for filtered search");

  assert.deepEqual(snapshot(), before, "css-ug record and chunks unchanged");
  assert.equal(liveChanges, changesBefore + 1, "the agent's scheme cache is refreshed");
});

test("the new scheme shows up in eligibility checks (same evaluateSchemes the API uses)", () => {
  const all = schemesCol.docs();
  const r = evaluateSchemes(all, { income: 200000, category: "SC", state: "UP", course_level: "UG", year_of_study: 2, gender: "FEMALE", marks_pct: 70 });
  assert.ok(r.eligible.some((s) => s.id === "demo-pms" && s.verified === true), JSON.stringify(r.near_misses.find((s) => s.id === "demo-pms")));
  const tooRich = evaluateSchemes(all, { income: 900000, category: "SC", state: "UP", course_level: "UG", year_of_study: 2, marks_pct: 70 });
  assert.ok(!tooRich.eligible.some((s) => s.id === "demo-pms"));
});

test("approving the same scheme twice can't double-ingest", async () => {
  assert.equal((await call("POST", "/api/admin/schemes/demo-pms/approve", admin)).status, 409);
  assert.equal((await call("POST", "/api/admin/schemes/demo-pms/ingest", admin)).status, 409);
});

test("reopen a live scheme, change it, re-approve: replaced in place, no duplicate record or chunks", async () => {
  const before = snapshot();
  const oldRun = schemesCol.docs().find((d) => d.id === "demo-pms").ingest_run;
  const ro = await call("POST", "/api/admin/schemes/demo-pms/reopen", admin);
  assert.equal(ro.status, 200);
  assert.equal(schemesCol.docs().filter((d) => d.id === "demo-pms").length, 1, "still live while being edited");

  const r = await review(admin, "demo-pms", ro.json.upload.rev, [
    { key: "benefit_amount", decision: "correct", value: "Rs 15,000 per year" },
    { key: "sections.documents", decision: "correct", value: "Caste certificate, income certificate, and Aadhaar card are needed. Also a bank passbook copy for the transfer of the money." },
  ]);
  assert.equal(r.status, 200);
  assert.equal((await call("POST", "/api/admin/schemes/demo-pms/approve", admin)).status, 202);
  await inq.idle();

  const recs = schemesCol.docs().filter((d) => d.id === "demo-pms");
  assert.equal(recs.length, 1);
  assert.equal(recs[0].benefit_amount, "Rs 15,000 per year");
  assert.notEqual(recs[0].ingest_run, oldRun);
  const mine = chunksCol.docs().filter((c) => c.scheme_id === "demo-pms");
  assert.equal(mine.length, chunkScheme(recs[0]).length, "old chunks gone, no duplicates");
  assert.ok(mine.every((c) => c.ingest_run === recs[0].ingest_run));
  assert.ok(mine.some((c) => /bank passbook/.test(c.text)));
  assert.deepEqual(snapshot(), before);
});

/* ---------------- Failures ---------------- */

test("embedding fails → ingest_failed, database untouched → retry succeeds", async () => {
  const before = { s: schemesCol.docs().length, c: chunksCol.docs().length };
  await uploadAndExtract(admin, "flaky-embed");
  await reviewEverything(admin, "flaky-embed");
  embedMode = "fail";
  assert.equal((await call("POST", "/api/admin/schemes/flaky-embed/approve", admin)).status, 202);
  await inq.idle();
  let u = (await call("GET", "/api/admin/schemes/flaky-embed", admin)).json.upload;
  assert.equal(u.status, STATUS.INGEST_FAILED);
  assert.match(u.error, /Embedding failed, nothing was changed/);
  assert.equal(u.ingest.embedding, "failed");
  assert.deepEqual({ s: schemesCol.docs().length, c: chunksCol.docs().length }, before, "no partial writes");

  embedMode = "ok";
  assert.equal((await call("POST", "/api/admin/schemes/flaky-embed/ingest", admin)).status, 202);
  await inq.idle();
  u = (await call("GET", "/api/admin/schemes/flaky-embed", admin)).json.upload;
  assert.equal(u.status, STATUS.INGESTED);
  assert.equal(schemesCol.docs().filter((d) => d.id === "flaky-embed").length, 1);
});

test("database write fails halfway → this run's chunks are cleaned up → retry leaves no duplicates", async () => {
  await uploadAndExtract(admin, "flaky-db");
  await reviewEverything(admin, "flaky-db");
  const realReplace = schemesCol.replaceOne;
  schemesCol.replaceOne = async () => { throw new Error("connection reset"); };
  try {
    await call("POST", "/api/admin/schemes/flaky-db/approve", admin);
    await inq.idle();
  } finally {
    schemesCol.replaceOne = realReplace;
  }
  let u = (await call("GET", "/api/admin/schemes/flaky-db", admin)).json.upload;
  assert.equal(u.status, STATUS.INGEST_FAILED);
  assert.match(u.error, /safe to retry/);
  assert.equal(chunksCol.docs().filter((c) => c.scheme_id === "flaky-db").length, 0, "half-written chunks removed");

  await call("POST", "/api/admin/schemes/flaky-db/ingest", admin);
  await inq.idle();
  u = (await call("GET", "/api/admin/schemes/flaky-db", admin)).json.upload;
  assert.equal(u.status, STATUS.INGESTED);
  const rec = schemesCol.docs().find((d) => d.id === "flaky-db");
  assert.equal(chunksCol.docs().filter((c) => c.scheme_id === "flaky-db").length, chunkScheme(rec).length);
});

test("after a restart, a job stuck in 'ingesting' becomes ingest_failed (retryable)", async () => {
  const col = fakeCollection();
  const store = makeUploadStore(async () => col);
  await col.insertOne({ scheme_id: "mid-ingest", status: STATUS.INGESTING, pdf: { filename: "x.pdf", size: 1 }, history: [] });
  await store.failInterruptedJobs();
  assert.equal((await store.get("mid-ingest")).status, STATUS.INGEST_FAILED);
});

/* ---------------- Delete, overview, bulk reload ---------------- */

test("deleting a live web scheme takes only it offline; file-based schemes can't be removed this way", async () => {
  const before = snapshot();
  const others = chunksCol.docs().filter((c) => c.scheme_id === "demo-pms").length;
  await uploadAndExtract(admin, "short-lived");
  await reviewEverything(admin, "short-lived");
  await call("POST", "/api/admin/schemes/short-lived/approve", admin);
  await inq.idle();
  assert.ok(schemesCol.docs().some((d) => d.id === "short-lived"));

  assert.equal((await call("DELETE", "/api/admin/schemes/short-lived", admin)).status, 200);
  assert.equal(schemesCol.docs().some((d) => d.id === "short-lived"), false);
  assert.equal(chunksCol.docs().filter((c) => c.scheme_id === "short-lived").length, 0);
  assert.equal(chunksCol.docs().filter((c) => c.scheme_id === "demo-pms").length, others);
  assert.deepEqual(snapshot(), before);

  const { removeOne } = await import("../lib/ingestOne.js");
  await assert.rejects(() => removeOne("css-ug", { schemesCol, chunksCol }), /not added through the website/);
  assert.deepEqual(snapshot(), before, "css-ug still there");
});

test("overview counts live schemes and uploads by status", async () => {
  const r = await call("GET", "/api/admin/overview", admin);
  assert.equal(r.status, 200);
  assert.equal(r.json.schemes.total, schemesCol.docs().length);
  assert.equal(r.json.schemes.from_uploads, schemesCol.docs().filter((d) => d.origin === "admin_upload").length);
  assert.ok(r.json.uploads.byStatus.ingested >= 2);
  assert.ok(r.json.uploads.byStatus.rejected >= 1);
});

test("npm run ingest (full reload) keeps web-added schemes and refuses id clashes", async () => {
  assert.deepEqual(findIdCollisions([{ id: "css-ug" }, { id: "pms-sc" }], ["demo-pms"]), []);
  assert.deepEqual(findIdCollisions([{ id: "css-ug" }, { id: "demo-pms" }], ["demo-pms"]), ["demo-pms"]);

  // Run the reload's delete step for real, on copies of the current data.
  const s2 = fakeCollection();
  const c2 = fakeCollection();
  for (const d of schemesCol.docs()) await s2.insertOne(structuredClone(d));
  for (const d of chunksCol.docs()) await c2.insertOne(structuredClone(d));
  const webIds = s2.docs().filter((d) => d.origin === "admin_upload").map((d) => d.id);
  assert.ok(webIds.length >= 2);
  const keep = bulkReloadFilters(webIds);
  await s2.deleteMany(keep.schemes);
  await c2.deleteMany(keep.chunks);

  assert.deepEqual(s2.docs().map((d) => d.id).sort(), [...webIds].sort(), "only file-based schemes were cleared");
  assert.equal(c2.docs().filter((c) => c.scheme_id === "css-ug").length, 0, "file-based chunks cleared for reload");
  for (const id of webIds) {
    assert.equal(
      c2.docs().filter((c) => c.scheme_id === id).length,
      chunksCol.docs().filter((c) => c.scheme_id === id).length,
      `${id} chunks kept`,
    );
  }
});

test("ingestOne itself refuses an unverified record and writes nothing (second lock behind approve)", async () => {
  const { ingestOne } = await import("../lib/ingestOne.js");
  const s3 = fakeCollection();
  const c3 = fakeCollection();
  const unverified = { ...structuredClone(CSS), id: "sneaky", verified: false };
  await assert.rejects(() => ingestOne(unverified, { schemesCol: s3, chunksCol: c3, embed: fakeEmbed }), /unverified/);
  assert.equal(s3.docs().length + c3.docs().length, 0);
});
