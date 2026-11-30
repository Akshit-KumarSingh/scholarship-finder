/**
 * Put ONE approved scheme live, without touching any other scheme.
 *
 * (scripts/ingest.js reloads everything with deleteMany({}); that's fine for
 * a full rebuild from data/schemes.json but would wipe every other scheme if
 * used for one upload. This file never deletes anything outside this id.)
 *
 * Order, so a failure can't leave a half-updated scheme:
 *   1. Check: valid record, verified by a human (same gate as npm run ingest).
 *   2. Chunk + embed EVERYTHING in memory first. If the embedding provider
 *      fails, we stop here and the database hasn't been touched.
 *   3. Insert the new chunks, tagged with a fresh `ingest_run` id.
 *   4. Upsert the scheme record (insert, or replace the old version).
 *   5. Delete this scheme's chunks from older runs.
 *   If 3–5 fail: delete this run's chunks again, so a retry starts clean.
 *   Retrying is always safe: step 5 removes whatever an earlier attempt left.
 *
 * Why not a MongoDB transaction? It would need a replica set, which a local
 * MongoDB install usually isn't. The steps above are safe on both. The only
 * side effect: for a moment during a re-ingest, search may see old and new
 * chunks of the same scheme together.
 */
import crypto from "node:crypto";
import { RecordSchema, selectIngestable } from "./verification.js";
import { chunkScheme } from "./chunk.js";

const BATCH = 32;

export async function ingestOne(record, { schemesCol, chunksCol, embed, origin = "admin_upload" }) {
  // 1. Same rules as the command-line ingest: only human-verified records.
  const parsed = RecordSchema.parse(record);
  selectIngestable([parsed]); // throws if verified !== true

  // 2. Embed first, write later.
  const pieces = chunkScheme(parsed);
  const vectors = [];
  try {
    for (let i = 0; i < pieces.length; i += BATCH) {
      vectors.push(...(await embed(pieces.slice(i, i + BATCH).map((c) => c.text))));
    }
  } catch (e) {
    const err = new Error(`Embedding failed, nothing was changed in the database: ${e.message}`);
    err.stage = "embedding";
    throw err;
  }
  if (vectors.length !== pieces.length) {
    throw Object.assign(new Error(`Expected ${pieces.length} embeddings, got ${vectors.length}`), { stage: "embedding" });
  }

  const run = crypto.randomUUID();
  const at = new Date();
  const docs = pieces.map((c, i) => ({ ...c, embedding: vectors[i], ingest_run: run, ingested_at: at }));

  try {
    // 3. New chunks in.
    for (let i = 0; i < docs.length; i += BATCH) await chunksCol.insertMany(docs.slice(i, i + BATCH));
    // 4. The record itself (replace if it already exists).
    await schemesCol.replaceOne(
      { id: parsed.id },
      { ...parsed, origin, ingest_run: run, ingested_at: at },
      { upsert: true },
    );
    // 5. Old chunks of THIS scheme out (filter always includes scheme_id).
    await chunksCol.deleteMany({ scheme_id: parsed.id, ingest_run: { $ne: run } });
  } catch (e) {
    await chunksCol.deleteMany({ scheme_id: parsed.id, ingest_run: run }).catch(() => {});
    const err = new Error(`Saving to the database failed (safe to retry): ${e.message}`);
    err.stage = "database";
    throw err;
  }

  return { chunks: docs.length, dims: vectors[0]?.length ?? 0, run, at };
}

/**
 * Take one web-added scheme offline: its chunks, then its record.
 * Refuses to touch schemes that came from data/schemes.json (no origin
 * "admin_upload"), so the website can never delete those.
 * Returns true if something was live and got removed.
 */
export async function removeOne(schemeId, { schemesCol, chunksCol }) {
  const live = await schemesCol.findOne({ id: schemeId });
  if (!live) return false;
  if (live.origin !== "admin_upload") {
    throw Object.assign(new Error(`${schemeId} was not added through the website; it can't be removed here`), { status: 409 });
  }
  await chunksCol.deleteMany({ scheme_id: schemeId });
  await schemesCol.deleteOne({ id: schemeId, origin: "admin_upload" });
  return true;
}

/**
 * For scripts/ingest.js (the full reload from data/schemes.json).
 * Schemes added through the website are not in that file, so the reload
 * must leave them alone, and a file record must not silently replace one.
 * Returns the ids that appear in both places (the reload refuses if any).
 */
export function findIdCollisions(fileRecords, webIds) {
  const web = new Set(webIds);
  return fileRecords.map((r) => r.id).filter((id) => web.has(id));
}

/** The delete filters the full reload uses: everything EXCEPT web-added schemes. */
export const bulkReloadFilters = (webIds) => ({
  schemes: { origin: { $ne: "admin_upload" } },
  chunks: { scheme_id: { $nin: webIds } },
});
