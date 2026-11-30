/**
 * A tiny in-process queue: runs jobs one at a time, in order.
 * One failing job never blocks the next (the .catch keeps the chain alive).
 * Used for both extraction (LLM) and ingestion (embeddings): one at a time
 * keeps us inside free-tier rate limits and avoids two jobs racing on the
 * same scheme.
 */
export function makeSerialQueue(run, label = "job") {
  let tail = Promise.resolve();
  let pending = 0;
  return {
    enqueue(id) {
      pending++;
      tail = tail
        .then(() => run(id))
        .catch((e) => console.error(`[${label} ${id}] unexpected`, e))
        .finally(() => pending--);
      return tail;
    },
    /** Resolves when every queued job has finished (used by tests). */
    idle: () => tail,
    get pending() {
      return pending;
    },
  };
}
