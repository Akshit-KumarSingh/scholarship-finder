/**
 * Phase 2: PDF upload, background extraction, status, retry, delete.
 * Real Express app + the real extraction pipeline (readPdfPages, runExtraction,
 * evidence checks) on test/fixtures/sample-scheme.pdf. Fakes: MongoDB
 * collections, PDF storage and the LLM (no API calls, no database).
 *   node --test test/uploads.test.js
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.JWT_SECRET = "test-secret-".padEnd(48, "x");
process.env.MONGODB_URI = "mongodb://127.0.0.1:1/never-used";
process.env.LLM_API_KEY = "unused";

const { createApp } = await import("../app.js");
const { makeUserStore } = await import("../lib/users.js");
const { makeUploadStore, encodeReview, decodeReview, STATUS } = await import("../lib/uploads.js");
const { makeExtractionQueue } = await import("../lib/extractionJobs.js");
const { slugify } = await import("../routes/adminSchemes.js");
const { hashPassword } = await import("../lib/auth/password.js");
const { COOKIE_NAME } = await import("../lib/auth/tokens.js");
const { fakeCollection } = await import("./helpers/fakeCollection.js");

const PDF = readFileSync(new URL("./fixtures/sample-scheme.pdf", import.meta.url));
const MAX = 200 * 1024; // small cap so the "too big" test is quick

// What a well-behaved model returns for the fixture: some values with real
// quotes, several left empty (null) so "missing" flags can be checked.
const Q = {
  name: "Demo Post Matric Scholarship (TEST FIXTURE, NOT A REAL SCHEME)",
  income: "The annual family income of the applicant should not exceed Rs. 2.5 lakh.",
  documents: "Applicants must upload the caste certificate, income certificate, last mark sheet and Aadhaar card.",
};
const f = (value, page, text) => ({ value, evidence: page ? [{ page, text }] : [] });
const GOOD = {
  fields: {
    name: f("Demo Post Matric Scholarship", 1, Q.name),
    authority: f(null),
    state: f(null),
    benefit_amount: f(null),
    deadline: f(null),
    "eligibility.income_max": f(250000, 2, Q.income),
    "eligibility.categories": f(null),
    "eligibility.course_levels": f(null),
    "eligibility.year_of_study": f(null),
    "eligibility.gender": f(null),
    "eligibility.min_marks_pct": f(75, 2, Q.income), // wrong on purpose: quote doesn't say 75
    "eligibility.min_board_percentile": f(null),
    "eligibility.requires_disability": f(null),
    "eligibility.domicile_required": f(null),
    "sections.eligibility": f(Q.income, 2, Q.income),
    "sections.benefits": f(null),
    "sections.documents": f(Q.documents, 3, Q.documents),
    "sections.process": f(null),
  },
};

let llmReply = JSON.stringify(GOOD); // tests swap this to simulate a bad model
let server, base, users, uploadCol, files, queue, liveIds;

before(async () => {
  const userCol = fakeCollection();
  users = makeUserStore(async () => userCol);
  await users.ensureIndexes();
  uploadCol = fakeCollection();
  const uploadStore = makeUploadStore(async () => uploadCol);
  await uploadStore.ensureIndexes();

  files = new Map();
  let nextId = 1;
  const pdfStorage = {
    async save(buf) {
      const id = String(nextId++).padStart(24, "0");
      files.set(id, Buffer.from(buf));
      return id;
    },
    async read(id) {
      if (!files.has(id)) throw new Error("FileNotFound");
      return files.get(id);
    },
    async remove(id) {
      files.delete(id);
    },
  };
  queue = makeExtractionQueue({ uploadStore, pdfStorage, callLlm: async () => llmReply, model: "fake" });
  liveIds = new Set(["css-ug"]);

  server = createApp({
    userStore: users,
    admin: { uploadStore, pdfStorage, extractionQueue: queue, liveSchemeExists: async (id) => liveIds.has(id), maxPdfBytes: MAX },
  }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

let n = 0;
async function login(role) {
  const email = `${role}${++n}@example.com`;
  await users.create({ name: role, email, passwordHash: await hashPassword("password123"), role });
  const res = await fetch(base + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123" }),
  });
  return res.headers.get("set-cookie").match(new RegExp(`${COOKIE_NAME}=([^;]*)`))[1];
}

async function call(method, path, cookie, body) {
  const res = await fetch(base + path, { method, headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}, body });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, json: type.includes("json") ? await res.json() : null, bytes: type.includes("pdf") ? Buffer.from(await res.arrayBuffer()) : null };
}

/** Build a multipart form like the browser's upload form will. */
function form({ file = PDF, filename = "scheme.pdf", ...fields } = {}) {
  const fd = new FormData();
  if (file !== null) fd.append("pdf", new Blob([file]), filename);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}
// Each test that expects success needs different bytes (duplicate-file check).
let salt = 0;
const uniquePdf = () => Buffer.concat([PDF, Buffer.from(`\n%salt ${++salt}\n`)]);

let admin;
before(async () => {
  admin = await login("admin");
});

/* ---------------- Access ---------------- */

test("viewer gets 403 and anonymous gets 401 on every upload route", async () => {
  const viewer = await login("viewer");
  assert.equal((await call("POST", "/api/admin/schemes/upload", viewer, form({ name: "X Scheme" }))).status, 403);
  assert.equal((await call("GET", "/api/admin/schemes", viewer)).status, 403);
  assert.equal((await call("GET", "/api/admin/schemes/anything/pdf", viewer)).status, 403);
  assert.equal((await call("POST", "/api/admin/schemes/upload", null, form({ name: "X Scheme" }))).status, 401);
  assert.equal(files.size, 0, "nothing was stored");
});

test("superadmin can use admin routes too", async () => {
  const boss = await login("superadmin");
  assert.equal((await call("GET", "/api/admin/schemes", boss)).status, 200);
});

/* ---------------- Happy path ---------------- */

test("valid PDF → 202 extracting → background extraction → in_review, with missing and doubtful fields flagged", async () => {
  const up = await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Demo Post Matric", scheme_id: "demo-pms", academic_year: "2026-27", source_url: "https://example.gov.in/demo" }));
  assert.equal(up.status, 202);
  assert.equal(up.json.upload.status, STATUS.EXTRACTING);
  assert.equal(up.json.upload.scheme_id, "demo-pms");

  await queue.idle();
  const got = await call("GET", "/api/admin/schemes/demo-pms", admin);
  assert.equal(got.status, 200);
  const u = got.json.upload;
  assert.equal(u.status, STATUS.IN_REVIEW);
  assert.equal(u.pages.length, 3, "page text kept for the reviewer");
  assert.equal(u.pdf.fileId, undefined, "storage ids are not exposed");

  const F = u.review.fields;
  assert.equal(Object.keys(F).length, 18, "fields come back as an object again");
  assert.equal(F["eligibility.income_max"].status, "pending", "real quote, matching value");
  assert.equal(F["eligibility.min_marks_pct"].status, "needs_review", "75 isn't in the quote: flagged");
  assert.equal(F.authority.status, "not_found", "model gave nothing: flagged as missing, not invented");
  assert.equal(F.authority.value, null);
  assert.ok(Object.values(F).every((x) => x.review === null), "nothing is human-verified by extraction");
  assert.notEqual(u.review.overall_status, "verified");
  assert.equal(u.review.academic_year, "2026-27");
  assert.deepEqual(u.history.map((h) => h.status), ["extracting", "in_review"]);

  const list = await call("GET", "/api/admin/schemes", admin);
  const row = list.json.uploads.find((x) => x.scheme_id === "demo-pms");
  assert.equal(row.pages, undefined, "list is a summary");
  assert.equal(row.fields.total, 18);
  assert.ok(row.fields.not_found > 0 && row.fields.needs_review > 0);
});

test("the original PDF can be downloaded by an admin, byte for byte", async () => {
  const bytes = uniquePdf();
  await call("POST", "/api/admin/schemes/upload", admin, form({ file: bytes, name: "Download Check" }));
  await queue.idle();
  const r = await call("GET", "/api/admin/schemes/download-check/pdf", admin);
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/pdf/);
  assert.ok(r.bytes.equals(bytes));
});

test("no scheme_id → one is made from the name", async () => {
  assert.equal(slugify("PM YASASVI Scholarship (2026–27)!"), "pm-yasasvi-scholarship-2026-27");
  const r = await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Auto ID Scheme" }));
  assert.equal(r.status, 202);
  assert.equal(r.json.upload.scheme_id, "auto-id-scheme");
  await queue.idle();
});

/* ---------------- Bad files ---------------- */

test("bad files are refused on the server", async () => {
  const cases = [
    [{ file: null, name: "No File" }, 400, "no_file"],
    [{ file: Buffer.from("hello"), filename: "notes.txt", name: "Txt" }, 400, "not_pdf"],
    [{ file: Buffer.from("MZ fake program"), filename: "sneaky.pdf", name: "Fake Pdf" }, 400, "not_pdf"],
    [{ file: Buffer.alloc(0), filename: "empty.pdf", name: "Empty" }, 400, "empty"],
    [{ file: Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(MAX + 1)]), name: "Huge" }, 413, "too_large"],
  ];
  for (const [opts, status, code] of cases) {
    const r = await call("POST", "/api/admin/schemes/upload", admin, form(opts));
    assert.equal(r.status, status, `${opts.name}: ${JSON.stringify(r.json)}`);
    assert.equal(r.json.code, code, opts.name);
  }
});

test("bad text fields are refused (path-like ids, bad URLs, missing name)", async () => {
  const cases = [
    { name: "Path", scheme_id: "../../etc/passwd" },
    { name: "Caps", scheme_id: "Has Spaces" },
    { name: "Bad URL", source_url: "javascript:alert(1)" },
    { name: "Bad Year", academic_year: "2026" },
    { name: "" },
    { name: "॥" }, // name with no a-z/0-9 and no id given → can't make an id
  ];
  for (const fields of cases) {
    const r = await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), ...fields }));
    assert.equal(r.status, 400, `${JSON.stringify(fields)} → ${JSON.stringify(r.json)}`);
  }
});

/* ---------------- Duplicates ---------------- */

test("duplicates: same id, same id as a live scheme, same file under a new id", async () => {
  const bytes = uniquePdf();
  assert.equal((await call("POST", "/api/admin/schemes/upload", admin, form({ file: bytes, name: "Dup", scheme_id: "dup-one" }))).status, 202);
  await queue.idle();
  const filesBefore = files.size;

  const sameId = await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Dup", scheme_id: "dup-one" }));
  assert.equal(sameId.status, 409);
  assert.equal(sameId.json.code, "duplicate_id");

  const live = await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Live", scheme_id: "css-ug" }));
  assert.equal(live.status, 409);
  assert.match(live.json.error, /already a live scheme/);

  const sameFile = await call("POST", "/api/admin/schemes/upload", admin, form({ file: bytes, name: "Dup two", scheme_id: "dup-two" }));
  assert.equal(sameFile.status, 409);
  assert.equal(sameFile.json.code, "duplicate_file");
  assert.match(sameFile.json.error, /dup-one/);

  assert.equal(files.size, filesBefore, "refused uploads store nothing");
});

/* ---------------- Failures, retry, restart ---------------- */

test("model returns junk → extraction_failed with a readable error → retry works", async () => {
  llmReply = "Sorry, I can't help with that";
  await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Flaky" }));
  await queue.idle();
  let u = (await call("GET", "/api/admin/schemes/flaky", admin)).json.upload;
  assert.equal(u.status, STATUS.EXTRACTION_FAILED);
  assert.match(u.error, /valid JSON/);

  llmReply = JSON.stringify(GOOD);
  const retry = await call("POST", "/api/admin/schemes/flaky/retry-extraction", admin);
  assert.equal(retry.status, 202);
  await queue.idle();
  u = (await call("GET", "/api/admin/schemes/flaky", admin)).json.upload;
  assert.equal(u.status, STATUS.IN_REVIEW);
  assert.equal(u.error, null);

  const again = await call("POST", "/api/admin/schemes/flaky/retry-extraction", admin);
  assert.equal(again.status, 409, "can't retry something that didn't fail");
});

test("one failing job doesn't block the next one in the queue", async () => {
  llmReply = "garbage";
  await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Queue A" }));
  llmReply = JSON.stringify(GOOD);
  // Second job queued behind the first; it reads llmReply when it runs.
  await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "Queue B" }));
  await queue.idle();
  assert.equal((await call("GET", "/api/admin/schemes/queue-b", admin)).json.upload.status, STATUS.IN_REVIEW);
});

test("after a restart, jobs left 'extracting' are marked failed (and can be retried)", async () => {
  const store = makeUploadStore(async () => uploadCol);
  await uploadCol.insertOne({ scheme_id: "stuck-one", status: STATUS.EXTRACTING, pdf: { filename: "x.pdf", size: 1 }, history: [] });
  assert.equal(await store.failInterruptedJobs(), 1);
  const s = await store.get("stuck-one");
  assert.equal(s.status, STATUS.EXTRACTION_FAILED);
  assert.match(s.error, /restarted/);
});

/* ---------------- Delete ---------------- */

test("delete removes the record and the stored PDF", async () => {
  await call("POST", "/api/admin/schemes/upload", admin, form({ file: uniquePdf(), name: "To Delete" }));
  await queue.idle();
  const before = files.size;
  assert.equal((await call("DELETE", "/api/admin/schemes/to-delete", admin)).status, 200);
  assert.equal(files.size, before - 1);
  assert.equal((await call("GET", "/api/admin/schemes/to-delete", admin)).status, 404);
  assert.equal((await call("DELETE", "/api/admin/schemes/to-delete", admin)).status, 404);
});

/* ---------------- Storage format ---------------- */

test("review fields with dots in their names survive the MongoDB encoding", () => {
  const review = { scheme_id: "x", fields: { "eligibility.income_max": { value: 1 }, name: { value: "A" } } };
  const stored = encodeReview(review);
  assert.ok(Array.isArray(stored.fields));
  assert.ok(stored.fields.every((f) => !Object.keys(f).some((k) => k.includes("."))), "no dotted keys stored");
  assert.deepEqual(decodeReview(stored), review);
});

test("even a database error inside a job doesn't stop the queue", async () => {
  const ran = [];
  const store = {
    async get(id) {
      if (id === "boom") throw new Error("database unreachable");
      ran.push(id);
      return null; // nothing to do
    },
  };
  const q = makeExtractionQueue({ uploadStore: store, pdfStorage: {}, callLlm: async () => "" });
  const quiet = console.error;
  console.error = () => {};
  try {
    q.enqueue("boom");
    q.enqueue("after-boom");
    await q.idle();
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(ran, ["after-boom"]);
  assert.equal(q.pending, 0);
});
