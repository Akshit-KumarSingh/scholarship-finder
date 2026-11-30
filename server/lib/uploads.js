/**
 * The `scheme_uploads` collection: one document per uploaded scholarship PDF,
 * from upload until it is live (or rejected).
 *
 *   { scheme_id (unique), name, source_url, apply_url, academic_year,
 *     pdf: { fileId, filename, size, sha256 },
 *     status, error, review, pages,
 *     uploadedBy: { id, email }, createdAt, updatedAt,
 *     history: [{ status, at, by, note }] }
 *
 * `review` is exactly the object lib/verification.js builds (buildReview),
 * the same thing the command-line flow keeps in data/review/<id>.json.
 *
 * Why the encode/decode: review.fields uses keys like "eligibility.income_max".
 * MongoDB treats a dot in a field name as "go inside a sub-object", which
 * breaks updates and queries. So in the database `fields` is stored as a list
 * [{ key: "eligibility.income_max", ... }] and turned back into an object on read.
 */

// Upload statuses, in the order a scheme moves through them:
//
//   extracting ─► in_review ─► ingesting ─► ingested (live)
//        │            │             │            │
//        ▼            ▼             ▼            └─ reopen ─► in_review
//   extraction_failed rejected  ingest_failed ─ retry ─► ingesting
//
// "Approve" = a human signs off → the record is finalized → ingesting.
export const STATUS = {
  EXTRACTING: "extracting", //        PDF saved, extraction queued or running
  EXTRACTION_FAILED: "extraction_failed", // see `error`; admin can retry
  IN_REVIEW: "in_review", //          extracted; waiting for human decisions
  REJECTED: "rejected", //            a human said no (reason kept)
  INGESTING: "ingesting", //          approved; chunking + embedding + saving
  INGEST_FAILED: "ingest_failed", //  see `error`; nothing half-written; retry
  INGESTED: "ingested", //            live for students and the chatbot
};

export const SCHEME_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

export function encodeReview(review) {
  if (!review) return null;
  return { ...review, fields: Object.entries(review.fields).map(([key, f]) => ({ key, ...f })) };
}

export function decodeReview(stored) {
  if (!stored) return null;
  if (!Array.isArray(stored.fields)) return stored;
  return {
    ...stored,
    fields: Object.fromEntries(stored.fields.map(({ key, ...f }) => [key, f])),
  };
}

const fromDb = (doc) => doc && { ...doc, _id: undefined, rev: doc.rev ?? 0, review: decodeReview(doc.review) };

/** Short version for lists: no page text, no field details, just counts. */
export function summarize(doc) {
  const fields = doc.review ? Object.values(decodeReview(doc.review).fields) : [];
  const count = (pred) => fields.filter(pred).length;
  return {
    scheme_id: doc.scheme_id,
    name: doc.name,
    status: doc.status,
    error: doc.error ?? null,
    approvedBy: doc.approvedBy ?? null,
    approvedAt: doc.approvedAt ?? null,
    rejectReason: doc.rejectReason ?? null,
    ingest: doc.ingest ?? null,
    pdf: { filename: doc.pdf.filename, size: doc.pdf.size },
    uploadedBy: doc.uploadedBy?.email,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    fields: doc.review
      ? {
          total: fields.length,
          reviewed: count((f) => f.review),
          needs_review: count((f) => !f.review && f.status === "needs_review"),
          not_found: count((f) => !f.review && f.status === "not_found"),
        }
      : null,
  };
}

export function makeUploadStore(getCol) {
  const entry = (status, by, note = "") => ({ status, at: new Date(), by, note });

  return {
    async ensureIndexes() {
      const col = await getCol();
      await col.createIndex({ scheme_id: 1 }, { unique: true });
      await col.createIndex({ "pdf.sha256": 1 });
    },

    async create(doc) {
      const now = new Date();
      const full = {
        ...doc,
        status: STATUS.EXTRACTING,
        error: null,
        review: null,
        pages: null,
        rev: 0,
        createdAt: now,
        updatedAt: now,
        history: [entry(STATUS.EXTRACTING, doc.uploadedBy.email, "uploaded")],
      };
      try {
        await (await getCol()).insertOne(full);
      } catch (e) {
        if (e.code === 11000) {
          const err = new Error(`Scheme id "${doc.scheme_id}" is already used by another upload`);
          err.status = 409;
          err.code = "duplicate_id";
          throw err;
        }
        throw e;
      }
      return fromDb(full);
    },

    async get(schemeId) {
      return fromDb(await (await getCol()).findOne({ scheme_id: schemeId }));
    },

    async findBySha(sha256) {
      return fromDb(await (await getCol()).findOne({ "pdf.sha256": sha256 }));
    },

    async list() {
      const rows = await (await getCol()).find({}).sort({ createdAt: -1 }).toArray();
      return rows.map(summarize);
    },

    /**
     * Move to a new status. `from` (optional) makes it conditional: only
     * changes if the status is still `from`, so two clicks can't both win.
     * Returns false if the condition didn't match.
     */
    async setStatus(schemeId, status, { by = "system", note = "", from, set = {} } = {}) {
      const filter = { scheme_id: schemeId, ...(from ? { status: from } : {}) };
      const r = await (await getCol()).updateOne(filter, {
        $set: { status, updatedAt: new Date(), ...set },
        $push: { history: entry(status, by, note) },
      });
      return r.matchedCount === 1;
    },

    async saveExtraction(schemeId, review, pages) {
      return this.setStatus(schemeId, STATUS.IN_REVIEW, {
        from: STATUS.EXTRACTING,
        note: `extracted ${pages.length} page(s)`,
        set: { review: encodeReview(review), pages, error: null },
      });
    },

    /**
     * Save human review decisions. Only while in_review, and only if nobody
     * else saved in between (`rev` = how many saves so far; a mismatch means
     * another admin changed it and this browser has an old copy).
     */
    async saveReview(schemeId, rev, review, meta, by, note) {
      // Records from before `rev` existed don't have the field: treat as 0.
      const revFilter = rev === 0 ? { $in: [0, null] } : rev;
      const r = await (await getCol()).updateOne(
        { scheme_id: schemeId, status: STATUS.IN_REVIEW, rev: revFilter },
        {
          $set: { review: encodeReview(review), ...meta, updatedAt: new Date() },
          $inc: { rev: 1 },
          $push: { history: entry(STATUS.IN_REVIEW, by, note) },
        },
      );
      return r.matchedCount === 1;
    },

    async remove(schemeId) {
      return (await (await getCol()).deleteOne({ scheme_id: schemeId })).deletedCount === 1;
    },

    /**
     * Run at server start. Extraction runs inside the server process, so a
     * restart (or Render putting the server to sleep) kills any job in
     * progress. Those are marked failed so the admin sees it and can retry,
     * instead of a status stuck on "extracting" forever.
     */
    async failInterruptedJobs() {
      const col = await getCol();
      let n = 0;
      for (const [from, to, what] of [
        [STATUS.EXTRACTING, STATUS.EXTRACTION_FAILED, "extracted"],
        [STATUS.INGESTING, STATUS.INGEST_FAILED, "ingested"],
      ]) {
        const r = await col.updateMany(
          { status: from },
          {
            $set: {
              status: to,
              error: `The server restarted while this was being ${what}. Click Retry.`,
              updatedAt: new Date(),
            },
            $push: { history: entry(to, "system", "server restart") },
          },
        );
        n += r.modifiedCount;
      }
      return n;
    },
  };
}
