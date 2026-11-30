/**
 * Background ingestion of an approved scheme: ingestOne() + status updates.
 * Embedding 20–50 chunks can take a while (the local model is slow on first
 * use while it downloads), so this doesn't run inside the HTTP request.
 */
import { ingestOne } from "./ingestOne.js";
import { STATUS } from "./uploads.js";
import { makeSerialQueue } from "./jobQueue.js";

export function makeIngestionQueue({ uploadStore, schemesCol, chunksCol, embed, provider = "", onChange = () => {} }) {
  async function run(schemeId) {
    const doc = await uploadStore.get(schemeId);
    if (!doc || doc.status !== STATUS.INGESTING) return;
    try {
      const r = await ingestOne(doc.record, { schemesCol: await schemesCol(), chunksCol: await chunksCol(), embed });
      await uploadStore.setStatus(schemeId, STATUS.INGESTED, {
        from: STATUS.INGESTING,
        note: `${r.chunks} chunks embedded (${r.dims} dims)`,
        set: {
          error: null,
          ingest: { chunks: r.chunks, dims: r.dims, provider, embedding: "ok", run: r.run, finishedAt: r.at },
        },
      });
      onChange(); // the chatbot's list of known schemes must refresh
    } catch (e) {
      await uploadStore
        .setStatus(schemeId, STATUS.INGEST_FAILED, {
          from: STATUS.INGESTING,
          note: `ingestion failed (${e.stage ?? "unknown"} stage)`,
          set: {
            error: String(e.message || e).slice(0, 500),
            ingest: { ...(doc.ingest ?? {}), embedding: e.stage === "embedding" ? "failed" : (doc.ingest?.embedding ?? null), failedStage: e.stage ?? null },
          },
        })
        .catch(() => {});
      console.error(`[ingest ${schemeId}]`, e.message);
    }
  }
  return makeSerialQueue(run, "ingest");
}
