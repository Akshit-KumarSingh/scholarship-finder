import { config, assertConfig } from "./lib/config.js";
import { getDb, users, schemes, chunks } from "./lib/db.js";
import { makeUserStore } from "./lib/users.js";
import { makeUploadStore } from "./lib/uploads.js";
import { makePdfStorage } from "./lib/pdfStorage.js";
import { makeExtractionQueue } from "./lib/extractionJobs.js";
import { makeIngestionQueue } from "./lib/ingestionJobs.js";
import { callExtractionLlm } from "./lib/llm.js";
import { embed } from "./lib/embed.js";
import { invalidateKnownSchemes } from "./lib/tools.js";
import { createApp } from "./app.js";

assertConfig();

const db = await getDb();
const userStore = makeUserStore(users);
const uploadStore = makeUploadStore(async () => db.collection("scheme_uploads"));
const pdfStorage = makePdfStorage(getDb);

// Indexes. Safe to run on every start.
await userStore.ensureIndexes();
await uploadStore.ensureIndexes();
await (await chunks()).createIndex({ scheme_id: 1 });
try {
  // Two schemes with the same id would confuse eligibility and the agent.
  await (await schemes()).createIndex({ id: 1 }, { unique: true });
} catch (e) {
  console.warn(`Warning: couldn't make schemes.id unique (are there duplicate ids?): ${e.message}`);
}

const stuck = await uploadStore.failInterruptedJobs();
if (stuck) console.log(`Marked ${stuck} interrupted job(s) as failed (they can be retried).`);

const extractionQueue = makeExtractionQueue({
  uploadStore,
  pdfStorage,
  callLlm: callExtractionLlm,
  model: config.llmModel,
});

const ingestionQueue = makeIngestionQueue({
  uploadStore,
  schemesCol: schemes,
  chunksCol: chunks,
  embed,
  provider: config.embedProvider,
  onChange: invalidateKnownSchemes, // the chatbot sees new schemes without a restart
});

const app = createApp({
  userStore,
  admin: {
    uploadStore,
    pdfStorage,
    extractionQueue,
    ingestionQueue,
    // An upload may not reuse the id of a scheme that's already live.
    liveSchemeExists: async (id) => Boolean(await (await schemes()).findOne({ id }, { projection: { _id: 1 } })),
    liveCollections: async () => ({ schemesCol: await schemes(), chunksCol: await chunks() }),
    onLiveChange: invalidateKnownSchemes,
  },
});

app.listen(config.port, () =>
  console.log(`Server on http://localhost:${config.port}  (vector: ${config.vectorBackend}, embed: ${config.embedProvider})`),
);
