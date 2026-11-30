/**
 * A tiny in-memory stand-in for a MongoDB collection: only the calls
 * lib/users.js makes, and only the query shapes it uses. Lets the auth tests
 * run with no database. It is NOT MongoDB: the real-database behaviour is
 * checked by hand (see the Phase 1 test steps).
 */
import { ObjectId } from "mongodb";

const same = (a, b) =>
  a instanceof ObjectId || b instanceof ObjectId
    ? String(a) === String(b)
    : a instanceof Date && b instanceof Date
      ? a.getTime() === b.getTime()
      : a === b;

// Supports "a.b" paths, like MongoDB.
const get = (doc, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), doc);
// Plain values, plus the few operators the app uses: $in, $nin, $ne.
// (Like MongoDB, null in $in also matches a missing field.)
const isOp = (v) => v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && Object.keys(v).some((k) => k.startsWith("$"));
const inList = (x, list) => list.some((v) => same(x, v) || (v === null && x === undefined));
function test(x, v) {
  if (!isOp(v)) return same(x, v);
  return Object.entries(v).every(([op, arg]) =>
    op === "$in" ? inList(x, arg) : op === "$nin" ? !inList(x, arg) : op === "$ne" ? !same(x, arg) : (() => { throw new Error(`fake: ${op} not supported`); })(),
  );
}
const matches = (doc, filter) => Object.entries(filter).every(([k, v]) => test(get(doc, k), v));

export function fakeCollection() {
  let docs = [];
  const unique = new Set();
  const clone = (d) => d && { ...structuredClone(d), _id: d._id };

  return {
    docs: () => docs,
    async createIndex(spec, opts = {}) {
      if (opts.unique) Object.keys(spec).forEach((k) => unique.add(k));
    },
    async insertOne(doc) {
      for (const k of unique) {
        if (docs.some((d) => d[k] === doc[k])) {
          const e = new Error("E11000 duplicate key");
          e.code = 11000;
          throw e;
        }
      }
      const _id = doc._id ?? new ObjectId();
      docs.push({ ...structuredClone(doc), _id });
      return { insertedId: _id };
    },
    async findOne(filter) {
      return clone(docs.find((d) => matches(d, filter)) ?? null);
    },
    find(filter) {
      let rows = docs.filter((d) => matches(d, filter));
      const cursor = {
        sort(spec) {
          const [[k, dir]] = Object.entries(spec);
          rows = [...rows].sort((a, b) => (a[k] > b[k] ? dir : a[k] < b[k] ? -dir : 0));
          return cursor;
        },
        async toArray() {
          return rows.map(clone);
        },
      };
      return cursor;
    },
    async countDocuments(filter) {
      return docs.filter((d) => matches(d, filter)).length;
    },
    async insertMany(list) {
      for (const d of list) await this.insertOne(d);
      return { insertedCount: list.length };
    },
    async replaceOne(filter, doc, opts = {}) {
      const i = docs.findIndex((d) => matches(d, filter));
      if (i === -1) {
        if (!opts.upsert) return { matchedCount: 0 };
        await this.insertOne(doc);
        return { matchedCount: 0, upsertedCount: 1 };
      }
      docs[i] = { ...structuredClone(doc), _id: docs[i]._id };
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteMany(filter) {
      const before = docs.length;
      docs = docs.filter((d) => !matches(d, filter));
      return { deletedCount: before - docs.length };
    },
    async deleteOne(filter) {
      const i = docs.findIndex((d) => matches(d, filter));
      if (i === -1) return { deletedCount: 0 };
      docs.splice(i, 1);
      return { deletedCount: 1 };
    },
    async updateMany(filter, update) {
      const hits = docs.filter((x) => matches(x, filter));
      for (const d of hits) apply(d, update);
      return { matchedCount: hits.length, modifiedCount: hits.length };
    },
    async updateOne(filter, update) {
      const d = docs.find((x) => matches(x, filter));
      if (!d) return { matchedCount: 0, modifiedCount: 0 };
      apply(d, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
}

function apply(d, update) {
  {
      Object.assign(d, structuredClone(update.$set ?? {}));
      for (const [k, n] of Object.entries(update.$inc ?? {})) d[k] = (d[k] ?? 0) + n;
      for (const [k, v] of Object.entries(update.$push ?? {})) d[k] = [...(d[k] ?? []), structuredClone(v)];
      for (const [k, cond] of Object.entries(update.$pull ?? {})) d[k] = (d[k] ?? []).filter((x) => !matches(x, cond));
  }
}
