/**
 * Runs extraction in the background so the upload request returns at once
 * (an LLM call can take a minute; the browser would time out waiting).
 *
 * Jobs run one at a time, in upload order. That keeps us under the free LLM
 * tier's rate limits. It's a plain in-process queue (no Redis): if the
 * server restarts mid-job, failInterruptedJobs() marks it failed at startup
 * and the admin clicks Retry.
 *
 * The extraction itself is the SAME code the command line uses:
 * readPdfPages → looksScanned → runExtraction (prompt + evidence checks).
 * Nothing here marks a field verified; only a human can (Phase 3).
 */
import { readPdfPages, looksScanned, runExtraction } from "./extract.js";
import { STATUS } from "./uploads.js";
import { makeSerialQueue } from "./jobQueue.js";

export function makeExtractionQueue({ uploadStore, pdfStorage, callLlm, model = "" }) {
  async function run(schemeId) {
    const doc = await uploadStore.get(schemeId);
    if (!doc || doc.status !== STATUS.EXTRACTING) return; // deleted or already handled
    const fail = (error) =>
      uploadStore.setStatus(schemeId, STATUS.EXTRACTION_FAILED, {
        from: STATUS.EXTRACTING,
        note: "extraction failed",
        set: { error },
      });

    try {
      const pages = await readPdfPages(await pdfStorage.read(doc.pdf.fileId));
      if (looksScanned(pages)) {
        return await fail(
          "Almost no text could be read. This looks like a scanned PDF (a photo of pages). " +
            "Find a text-based PDF of the scheme instead.",
        );
      }
      const review = await runExtraction({
        pages,
        schemeId,
        sourcePdf: doc.pdf.filename,
        meta: {
          source_url: doc.source_url,
          apply_url: doc.apply_url,
          academic_year: doc.academic_year,
          model,
        },
        callLlm,
      });
      await uploadStore.saveExtraction(schemeId, review, pages);
    } catch (e) {
      // Keep the message short and readable; the raw model output can be huge.
      await fail(String(e.message || e).slice(0, 500)).catch(() => {});
      console.error(`[extract ${schemeId}]`, e.message);
    }
  }

  return makeSerialQueue(run, "extract");
}
