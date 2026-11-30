# Admin, login and PDF-upload system

How students log in, and how an admin turns an official scheme PDF into a live,
human-verified scheme that the eligibility checker and the chatbot can use,
without editing JSON files or running scripts.

---

## 1. Before and after

**Before:** no login. Every endpoint was public. New schemes were added by hand on
the command line: `extract.js` → `review.js` → `finalize.js` (writes
`data/schemes.json`) → `ingest.js` (deletes **all** schemes and chunks, then
reloads everything).

**After:**

```
Browser (React)                     Express                           MongoDB
──────────────                      ───────                           ───────
/login /register  ──┐
/  (student page) ──┼─ /api/* ───►  authenticate (cookie → user, role from DB)
/admin/*          ──┘                 │
                                      ├─ student routes  (any logged-in user)
                                      ├─ admin routes    (admin, superadmin)
                                      └─ user mgmt       (superadmin)
                                                                       users
  upload PDF ──► POST /upload ──► GridFS ──► extraction queue ────────► scheme_uploads
                                               (readPdfPages, runExtraction)
  review     ──► PUT /review  ──► applyDecision (per field, who + when)
  approve    ──► POST /approve ─► finalizeRecord ──► ingestion queue
                                               (chunkScheme, embed,
                                                ingestOne: this id only) ──► schemes + chunks
                                               invalidateKnownSchemes() ──► chatbot sees it
```

The frontend is split into layers: **UI** (`components/`, `pages/`) → **Hooks**
(`hooks/`) → **State** (`state/`) → **API** (`api/`). The browser only ever talks to
its own site. `/api` is forwarded to Express by Vite in development, and by
`client/vercel.json` in production.

## 2. Roles

| Role | Who | Can |
|---|---|---|
| `viewer` | everyone who signs up | eligibility, chat, scheme list |
| `admin` | promoted by a superadmin | + upload, review, approve/reject, retry, reopen, delete uploads |
| `superadmin` | created by `scripts/create-superadmin.js` | + view users, change roles |

Rules enforced on the **server**:
- Sign-up always creates a `viewer`. Any `role` in the request is ignored.
- The role is read from MongoDB on every request. It is never stored in the token or trusted from the browser.
- Changing a role, or logging out, bumps `tokenVersion`, which ends every older session immediately.
- Nobody can change their own role, and the last superadmin can't be demoted.

## 3. Database changes

Nothing in the existing `schemes` / `chunks` documents was renamed or removed.

| Collection | New? | What |
|---|---|---|
| `users` | new | `email` (unique, lowercase), `name`, `passwordHash` (bcrypt, cost 12), `role`, `tokenVersion`, `roleHistory`, `createdAt` |
| `scheme_uploads` | new | one per uploaded PDF: `scheme_id` (unique), `status`, `review` (the same object `buildReview` makes), `pages`, `record` (after approval), `ingest`, `history`, `rev`, who approved/rejected |
| `scheme_pdfs.files` / `.chunks` | new (GridFS) | the uploaded PDFs |
| `schemes` | extra fields on web-added schemes only | `origin: "admin_upload"`, `ingest_run`, `ingested_at`. Unique index on `id` |
| `chunks` | extra fields on web-added chunks only | `ingest_run`, `ingested_at`. Index on `scheme_id` |

## 4. A new scheme's journey

```
PDF upload ─► extracting ─► in_review ─► (human decisions) ─► Approve ─► ingesting ─► ingested (live)
                 │              │                                            │
         extraction_failed   rejected                                  ingest_failed
           (Retry)                                                       (Retry)
```

1. **Upload** (`POST /api/admin/schemes/upload`). Multer keeps the file in memory (10 MB max). The server checks: the name ends in `.pdf`, the file isn't empty, it really starts with `%PDF-`, the ID is valid and not already used (by an upload or a live scheme), and the same file hasn't been uploaded before (SHA-256). The PDF goes to GridFS, never a public folder. The reply is `202` right away.
2. **Extraction** (background queue, one job at a time). The same code as the command line: `readPdfPages` → `looksScanned` → `runExtraction` (prompt + evidence checks). Missing values stay empty and are flagged `not_found`; values that don't match their quote are flagged `needs_review`. **Nothing is marked verified.**
3. **Human review** (`PUT /:id/review`). Each decision (approve / correct / not in PDF) goes through `applyDecision`, which keeps the model's original value, the reviewer, the time, any note and earlier decisions. A save is all-or-nothing, and is refused (409) if someone else saved in between.
4. **Approve** (`POST /:id/approve`). `finalizeRecord` refuses unless **every** field has a human decision and the academic year is set, so the LLM's output can never be approved on its own.
5. **Ingest** (background). `ingestOne`: check the record is valid and verified → chunk with `chunkScheme` → embed **everything first** (if that fails, nothing is written) → insert the new chunks tagged with a run ID → upsert the record → delete only *this scheme's* older chunks. If a write fails, this run's chunks are removed, so retrying is always safe. Other schemes are never touched.
6. **Live.** `check_eligibility` reads MongoDB on every request, so it sees the scheme at once; `invalidateKnownSchemes()` makes the chatbot see it without a restart.

**Changing a live scheme:** Reopen → edit → Approve. It stays live with the old version until the new one is ingested.
**Removing one:** Delete (only schemes with `origin: "admin_upload"`).

`npm run ingest` (the full reload from `data/schemes.json`) now **keeps** web-added
schemes, and refuses to run if an ID appears in both places.

## 5. Endpoints

All replies are JSON. Errors look like `{ "error": "readable message", "code": "short_code" }`.

**Login (public):**

| Method | Path | Body | Reply |
|---|---|---|---|
| POST | `/api/auth/register` | `{ name, email, password }` | 201 `{ user }` + cookie. 409 `duplicate` |
| POST | `/api/auth/login` | `{ email, password }` | 200 `{ user }` + cookie. 401 `bad_credentials` |
| POST | `/api/auth/logout` | – | 200 `{ ok: true }` (ends all sessions) |
| GET | `/api/auth/me` | – | 200 `{ user }`. 401 `not_logged_in` / `expired` / `invalid` / `revoked` |

**Student (any logged-in user):** `GET /api/schemes`, `POST /api/eligibility`,
`POST /api/chat` (30 messages per user per 10 min). `GET /api/health` stays public.

**Admin (admin + superadmin; a viewer gets 403):**

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/overview` | counts of live schemes and uploads by status |
| POST | `/api/admin/schemes/upload` | multipart: `pdf`, `name`, optional `scheme_id`, `source_url`, `apply_url`, `academic_year` → 202 |
| GET | `/api/admin/schemes` | list (summary per upload) |
| GET | `/api/admin/schemes/:id` | full review + `blockers` + `fieldSpecs` |
| GET | `/api/admin/schemes/:id/pdf` | the original PDF |
| PUT | `/api/admin/schemes/:id/review` | `{ rev, decisions: [{ key, decision, value?, note? }], meta? }` |
| POST | `/api/admin/schemes/:id/approve` | → 202 (ingests in background). 400 `not_ready` with `blockers` |
| POST | `/api/admin/schemes/:id/reject` | `{ reason }` |
| POST | `/api/admin/schemes/:id/retry-extraction` | only after `extraction_failed` |
| POST | `/api/admin/schemes/:id/ingest` | only after `ingest_failed` |
| POST | `/api/admin/schemes/:id/reopen` | only when live |
| DELETE | `/api/admin/schemes/:id` | also takes it offline if live |

Example review save:

```json
PUT /api/admin/schemes/demo-pms/review
{ "rev": 0,
  "decisions": [
    { "key": "eligibility.min_marks_pct", "decision": "correct", "value": 60, "note": "page 2 says 60%" },
    { "key": "eligibility.gender", "decision": "not_found" },
    { "key": "name", "decision": "approve" } ],
  "meta": { "academic_year": "2026-27" } }
```

**Superadmin:** `GET /api/admin/users`, `PATCH /api/admin/users/:id/role` `{ role }`
(400 `self`, 409 `last_superadmin`).

## 6. Environment variables (server/.env)

| Name | Required | Meaning |
|---|---|---|
| `JWT_SECRET` | **yes (new)** | 32+ random characters. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `SESSION_HOURS` | no (24) | how long a login lasts |
| `CLIENT_ORIGIN` | no (`http://localhost:5173`) | sites allowed to call the API directly |
| `NODE_ENV` | `production` on Render | secure cookies, hides internal error text |
| `TRUST_PROXY` | no (1) | set **2** on Render when the site goes through the Vercel rewrite |
| existing: `MONGODB_URI`, `LLM_*`, `EMBED_PROVIDER`, `VECTOR_BACKEND`, … | unchanged | |

`client/.env`: leave `VITE_API_URL` **unset**.

## 7. Dependencies added

Server: `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `express-rate-limit`, `multer@2`
(non-breaking `npm audit fix` applied). Client: `react-router-dom@7`.

## 8. Running it

```bash
# first time only: create the superadmin (asks for the password, hidden)
cd server
node scripts/create-superadmin.js --email you@example.com --name "Your Name"

npm run dev          # Terminal 1: API on :3000 (restarts only on code changes)
npm run test:unit    # offline tests (no database, no API calls)

cd ../client
npm run dev          # Terminal 2: http://localhost:5173 (forwards /api to :3000)
```

**Deploying:** in `client/vercel.json`, replace `YOUR-RENDER-SERVICE.onrender.com` with
your Render address. On Render set `JWT_SECRET`, `NODE_ENV=production`, `TRUST_PROXY=2`.

## 9. Testing

- `npm run test:unit`: **96 tests**. 45 existing + login/roles (19), upload (14), review/approve/ingest (18). They run the real Express app and the real extraction / verification / chunking code, with in-memory stand-ins for MongoDB, the LLM and embeddings. Each safety rule was also broken on purpose to confirm a test catches it.
- Hand-tested against the real MongoDB Atlas + Gemini: superadmin script, sign-up/login/403/role revocation, upload + bad-file refusals, real extraction, review → approve → ingest → eligibility + chatbot, failed ingest → retry, login pages.

## 10. Known limits and next steps

- **The job queue lives inside the server process.** A restart (or Render's free tier sleeping) stops a running job. It's marked failed at startup and can be retried, but long-running hosting or a real queue (e.g. a `jobs` collection polled by a worker) would be sturdier.
- **No MongoDB transaction** (it would need a replica set). Ingestion uses run IDs instead; while a live scheme is being re-ingested, search can briefly see old and new chunks together.
- The 15 file-based schemes are still edited with the command-line scripts; the website only manages schemes uploaded through it.
- No password reset or email verification yet.
- `npm audit` still lists issues inside `@xenova/transformers` (the local embedding model). Fixing them needs a major upgrade; check embeddings still match before doing it.
- Scanned (image-only) PDFs are refused; there is no OCR.
