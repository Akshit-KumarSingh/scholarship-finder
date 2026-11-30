/**
 * Admin (and superadmin) only. Every route checks login + role on the server.
 *
 * POST   /api/admin/schemes/upload          multipart: pdf + name [+ scheme_id, source_url, apply_url, academic_year]
 *                                           → 202 { upload }   (extraction runs in the background)
 * GET    /api/admin/schemes                 → 200 { uploads: [summary] }
 * GET    /api/admin/schemes/:id             → 200 { upload }   (full review, for the review screen)
 * GET    /api/admin/schemes/:id/pdf         → the original PDF
 * POST   /api/admin/schemes/:id/retry-extraction → 202 { upload }  (only after a failed extraction)
 * PUT    /api/admin/schemes/:id/review      { rev, decisions: [{key, decision, value?, note?}], meta? } → 200 { upload }
 * POST   /api/admin/schemes/:id/approve     → 202 { upload }   (finalize + start ingestion)
 * POST   /api/admin/schemes/:id/reject      { reason } → 200 { upload }
 * POST   /api/admin/schemes/:id/ingest      → 202 { upload }   (retry after ingest_failed)
 * POST   /api/admin/schemes/:id/reopen      → 200 { upload }   (edit a live scheme; stays live until re-approved)
 * DELETE /api/admin/schemes/:id             → 200 { ok: true } (also takes it offline if it was live)
 *
 * GET    /api/admin/overview                → 200 { schemes, uploads }  (adminOverviewRouter)
 */
import { Router } from "express";
import crypto from "node:crypto";
import multer from "multer";
import { authenticate, authorizeAdmin } from "../lib/auth/middleware.js";
import { UploadSchema, ReviewUpdateSchema, RejectSchema, describeError } from "../lib/validate.js";
import { STATUS, SCHEME_ID_RE, summarize } from "../lib/uploads.js";
import { FIELDS, applyDecision, blockers, finalizeRecord, upgradeReview } from "../lib/verification.js";
import { removeOne } from "../lib/ingestOne.js";

// What the review screen needs to know about each field (no zod internals).
const FIELD_SPECS = FIELDS.map(({ key, label, kind, required, empty }) => ({ key, label, kind, required: Boolean(required), empty }));

/** The full record for the review screen: review + what still blocks approval. */
function fullView(doc) {
  const { pdf, record, ...rest } = doc;
  const review = doc.review && structuredClone(doc.review);
  if (review) upgradeReview(review);
  return {
    ...rest,
    review,
    pdf: { filename: pdf.filename, size: pdf.size, sha256: pdf.sha256 },
    blockers: review ? blockers(review) : [],
    fieldSpecs: FIELD_SPECS,
  };
}

export const DEFAULT_MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

/** "PM YASASVI Scholarship 2026" → "pm-yasasvi-scholarship-2026" */
export function slugify(name) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

/** Keep only safe characters in a filename we echo back in headers. */
const safeName = (n) => (n || "scheme.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "scheme.pdf";

export function adminSchemesRouter({
  userStore,
  uploadStore,
  pdfStorage,
  extractionQueue,
  ingestionQueue,
  liveSchemeExists,
  liveCollections, // async () => ({ schemesCol, chunksCol }) for taking schemes offline
  onLiveChange = () => {},
  maxPdfBytes = DEFAULT_MAX_PDF_BYTES,
}) {
  const r = Router();
  r.use(authenticate(userStore), authorizeAdmin);

  const fail = (res, status, code, error) => res.status(status).json({ error, code });

  // Held in memory (never written to disk), max one file, size-capped by multer.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxPdfBytes, files: 1, fields: 10, fieldSize: 2000, parts: 12 },
  }).single("pdf");

  const receive = (req, res, next) =>
    upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") {
        return fail(res, 413, "too_large", `The PDF is too big (max ${Math.round(maxPdfBytes / 1024 / 1024)} MB)`);
      }
      return fail(res, 400, "bad_upload", `Upload problem: ${err.message}`);
    });

  // :id must look like a scheme id before we touch the database.
  r.param("id", (req, res, next, id) => (SCHEME_ID_RE.test(id) ? next() : fail(res, 404, "not_found", "No such upload")));

  r.post("/upload", receive, async (req, res, next) => {
    const file = req.file;
    // Checks run here on the server; the browser's checks are only a convenience.
    if (!file) return fail(res, 400, "no_file", 'Attach the PDF in a form field called "pdf"');
    if (!/\.pdf$/i.test(file.originalname)) return fail(res, 400, "not_pdf", "The file name must end in .pdf");
    if (file.size === 0) return fail(res, 400, "empty", "The file is empty");
    // Real PDFs start with the bytes "%PDF-". A renamed .txt or .exe doesn't.
    if (file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return fail(res, 400, "not_pdf", "This file is not really a PDF (its contents don't start like one)");
    }

    const parsed = UploadSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, "invalid", describeError(parsed.error));
    const meta = parsed.data;
    const schemeId = meta.scheme_id || slugify(meta.name);
    if (!SCHEME_ID_RE.test(schemeId)) {
      return fail(res, 400, "invalid", "Couldn't make an id from the name. Type a scheme ID (like pm-yasasvi).");
    }

    try {
      if (await liveSchemeExists(schemeId)) {
        return fail(res, 409, "duplicate_id", `"${schemeId}" is already a live scheme. Choose another ID.`);
      }
      if (await uploadStore.get(schemeId)) {
        return fail(res, 409, "duplicate_id", `"${schemeId}" is already uploaded. Open it from the list instead.`);
      }
      const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
      const same = await uploadStore.findBySha(sha256);
      if (same) {
        return fail(res, 409, "duplicate_file", `This exact PDF was already uploaded as "${same.scheme_id}".`);
      }

      const filename = safeName(file.originalname);
      const fileId = await pdfStorage.save(file.buffer, filename, { scheme_id: schemeId, sha256 });
      let doc;
      try {
        doc = await uploadStore.create({
          scheme_id: schemeId,
          name: meta.name,
          source_url: meta.source_url,
          apply_url: meta.apply_url,
          academic_year: meta.academic_year,
          pdf: { fileId, filename, size: file.size, sha256 },
          uploadedBy: { id: String(req.user._id), email: req.user.email },
        });
      } catch (e) {
        await pdfStorage.remove(fileId); // don't leave an orphan file behind
        throw e;
      }
      extractionQueue.enqueue(schemeId);
      res.status(202).json({ upload: summarize(doc) });
    } catch (e) {
      if (e.status) return fail(res, e.status, e.code, e.message);
      next(e);
    }
  });

  r.get("/", async (_req, res, next) => {
    try {
      res.json({ uploads: await uploadStore.list() });
    } catch (e) {
      next(e);
    }
  });

  r.get("/:id", async (req, res, next) => {
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      res.json({ upload: fullView(doc) });
    } catch (e) {
      next(e);
    }
  });

  r.get("/:id/pdf", async (req, res, next) => {
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      const bytes = await pdfStorage.read(doc.pdf.fileId);
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName(doc.pdf.filename)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.send(bytes);
    } catch (e) {
      next(e);
    }
  });

  r.post("/:id/retry-extraction", async (req, res, next) => {
    try {
      const ok = await uploadStore.setStatus(req.params.id, STATUS.EXTRACTING, {
        from: STATUS.EXTRACTION_FAILED,
        by: req.user.email,
        note: "retry",
        set: { error: null },
      });
      if (!ok) {
        const doc = await uploadStore.get(req.params.id);
        if (!doc) return fail(res, 404, "not_found", "No such upload");
        return fail(res, 409, "wrong_status", `Only a failed extraction can be retried (status is "${doc.status}")`);
      }
      extractionQueue.enqueue(req.params.id);
      res.status(202).json({ upload: summarize(await uploadStore.get(req.params.id)) });
    } catch (e) {
      next(e);
    }
  });

  /* ---------------- Human review ---------------- */

  r.put("/:id/review", async (req, res, next) => {
    const parsed = ReviewUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, "invalid", describeError(parsed.error));
    const { rev, decisions, meta } = parsed.data;
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      if (doc.status !== STATUS.IN_REVIEW) {
        return fail(res, 409, "wrong_status", `Only schemes in review can be edited (status is "${doc.status}")`);
      }

      // Apply every decision to a copy; save only if ALL are valid.
      // applyDecision is the same function the command-line review uses:
      // it records who decided, when, and keeps the model's original value.
      const review = structuredClone(doc.review);
      upgradeReview(review);
      const errors = [];
      for (const d of decisions) {
        try {
          applyDecision(review, d.key, d.decision, { by: req.user.email, value: d.value, note: d.note ?? "" });
        } catch (e) {
          errors.push({ key: d.key, error: e.message });
        }
      }
      if (errors.length) {
        return res.status(400).json({ error: "Some changes are not valid. Nothing was saved.", code: "invalid", errors });
      }
      const cleanMeta = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
      Object.assign(review, cleanMeta);

      const ok = await uploadStore.saveReview(
        doc.scheme_id,
        rev,
        review,
        cleanMeta,
        req.user.email,
        `${decisions.length} decision(s)${Object.keys(cleanMeta).length ? " + details" : ""}`,
      );
      if (!ok) {
        return fail(res, 409, "stale", "Someone else saved changes to this scheme. Reload to see them, then redo yours.");
      }
      res.json({ upload: fullView(await uploadStore.get(doc.scheme_id)) });
    } catch (e) {
      next(e);
    }
  });

  // A human signs off. finalizeRecord refuses unless EVERY field has a human
  // decision, so the LLM's output alone can never be approved.
  r.post("/:id/approve", async (req, res, next) => {
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      if (doc.status !== STATUS.IN_REVIEW) {
        return fail(res, 409, "wrong_status", `Only schemes in review can be approved (status is "${doc.status}")`);
      }
      const review = structuredClone(doc.review);
      upgradeReview(review);
      let record;
      try {
        record = finalizeRecord(review);
      } catch (e) {
        return res.status(400).json({ error: e.message, code: "not_ready", blockers: e.blockers ?? [] });
      }
      record.verification = { ...record.verification, review_file: `scheme_uploads/${doc.scheme_id}` };

      const now = new Date();
      const ok = await uploadStore.setStatus(doc.scheme_id, STATUS.INGESTING, {
        from: STATUS.IN_REVIEW,
        by: req.user.email,
        note: "approved",
        set: { record, approvedBy: req.user.email, approvedAt: now, error: null },
      });
      if (!ok) return fail(res, 409, "stale", "This scheme changed while you were approving. Reload and try again.");
      ingestionQueue.enqueue(doc.scheme_id);
      res.status(202).json({ upload: fullView(await uploadStore.get(doc.scheme_id)) });
    } catch (e) {
      next(e);
    }
  });

  r.post("/:id/reject", async (req, res, next) => {
    const parsed = RejectSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, "invalid", describeError(parsed.error));
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      if (![STATUS.IN_REVIEW, STATUS.EXTRACTION_FAILED].includes(doc.status)) {
        return fail(res, 409, "wrong_status", `Can't reject a scheme whose status is "${doc.status}"`);
      }
      await uploadStore.setStatus(doc.scheme_id, STATUS.REJECTED, {
        from: doc.status,
        by: req.user.email,
        note: parsed.data.reason,
        set: { rejectReason: parsed.data.reason, rejectedBy: req.user.email, rejectedAt: new Date() },
      });
      res.json({ upload: fullView(await uploadStore.get(doc.scheme_id)) });
    } catch (e) {
      next(e);
    }
  });

  /* ---------------- Ingestion ---------------- */

  r.post("/:id/ingest", async (req, res, next) => {
    try {
      const ok = await uploadStore.setStatus(req.params.id, STATUS.INGESTING, {
        from: STATUS.INGEST_FAILED,
        by: req.user.email,
        note: "retry ingestion",
        set: { error: null },
      });
      if (!ok) {
        const doc = await uploadStore.get(req.params.id);
        if (!doc) return fail(res, 404, "not_found", "No such upload");
        return fail(res, 409, "wrong_status", `Only a failed ingestion can be retried (status is "${doc.status}")`);
      }
      ingestionQueue.enqueue(req.params.id);
      res.status(202).json({ upload: fullView(await uploadStore.get(req.params.id)) });
    } catch (e) {
      next(e);
    }
  });

  // Edit a live scheme. Students keep seeing the old version until the
  // changes are approved and ingested again (which replaces it).
  r.post("/:id/reopen", async (req, res, next) => {
    try {
      const ok = await uploadStore.setStatus(req.params.id, STATUS.IN_REVIEW, {
        from: STATUS.INGESTED,
        by: req.user.email,
        note: "reopened for editing (live version unchanged until re-approved)",
      });
      if (!ok) {
        const doc = await uploadStore.get(req.params.id);
        if (!doc) return fail(res, 404, "not_found", "No such upload");
        return fail(res, 409, "wrong_status", `Only live schemes can be reopened (status is "${doc.status}")`);
      }
      res.json({ upload: fullView(await uploadStore.get(req.params.id)) });
    } catch (e) {
      next(e);
    }
  });

  // Not while a job is running on it. If it was live, it goes offline first.
  r.delete("/:id", async (req, res, next) => {
    try {
      const doc = await uploadStore.get(req.params.id);
      if (!doc) return fail(res, 404, "not_found", "No such upload");
      if ([STATUS.EXTRACTING, STATUS.INGESTING].includes(doc.status)) {
        return fail(res, 409, "wrong_status", "Wait for the current job to finish before deleting");
      }
      if (doc.ingest) {
        try {
          if (await removeOne(doc.scheme_id, await liveCollections())) onLiveChange();
        } catch (e) {
          if (e.status) return fail(res, e.status, "not_web_scheme", e.message);
          throw e;
        }
      }
      await uploadStore.remove(doc.scheme_id);
      await pdfStorage.remove(doc.pdf.fileId);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  return r;
}

/** GET /api/admin/overview: the numbers for the admin dashboard. */
export function adminOverviewRouter({ userStore, uploadStore, liveCollections }) {
  const r = Router();
  r.use(authenticate(userStore), authorizeAdmin);
  r.get("/", async (_req, res, next) => {
    try {
      const { schemesCol } = await liveCollections();
      const [total, verified, fromUploads, uploads] = await Promise.all([
        schemesCol.countDocuments({}),
        schemesCol.countDocuments({ verified: true }),
        schemesCol.countDocuments({ origin: "admin_upload" }),
        uploadStore.list(),
      ]);
      const byStatus = Object.fromEntries(Object.values(STATUS).map((s) => [s, 0]));
      for (const u of uploads) byStatus[u.status] = (byStatus[u.status] ?? 0) + 1;
      res.json({
        schemes: { total, verified, unverified: total - verified, from_uploads: fromUploads },
        uploads: { total: uploads.length, byStatus },
      });
    } catch (e) {
      next(e);
    }
  });
  return r;
}
