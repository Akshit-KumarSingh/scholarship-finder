/**
 * Uploaded PDFs live inside MongoDB (GridFS, bucket "scheme_pdfs"), not on
 * the server's disk. Two reasons:
 *   - Render's free tier wipes the disk on every restart/redeploy;
 *   - nothing here is a public folder, so a PDF can only be fetched through
 *     the admin-only route.
 * GridFS = MongoDB's built-in way to store files bigger than one document
 * (it splits them into 255 KB pieces).
 */
import { GridFSBucket, ObjectId } from "mongodb";

export function makePdfStorage(getDb) {
  let bucket;
  const b = async () => (bucket ??= new GridFSBucket(await getDb(), { bucketName: "scheme_pdfs" }));

  return {
    async save(buffer, filename, metadata) {
      const stream = (await b()).openUploadStream(filename, { metadata, contentType: "application/pdf" });
      await new Promise((resolve, reject) => {
        stream.once("finish", resolve);
        stream.once("error", reject);
        stream.end(buffer);
      });
      return String(stream.id);
    },

    async read(fileId) {
      const chunks = [];
      for await (const c of (await b()).openDownloadStream(new ObjectId(fileId))) chunks.push(c);
      return Buffer.concat(chunks);
    },

    async remove(fileId) {
      try {
        await (await b()).delete(new ObjectId(fileId));
      } catch (e) {
        if (!/FileNotFound|not found/i.test(e.message)) throw e;
      }
    },
  };
}
