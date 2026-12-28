#!/usr/bin/env node
// Checks a restored Hirex database: the main collections are present, and every recording and snapshot
// that a row points to exists in GridFS with all of its chunks.
//
//   node scripts/verify-restore.mjs --uri mongodb://localhost:27017 --db recruitix_restore_check
//
// Read-only. Exits 1 when a reference does not resolve or a file is missing chunks, so it can run in a scheduled job.
import { MongoClient } from 'mongodb';
import { pathToFileURL } from 'node:url';

/** Collections a working Hirex database has. Empty ones are fine; missing ones are reported. */
export const CORE_COLLECTIONS = ['users', 'companies', 'questionBank', 'examSessions', 'examResponses', 'scheduledExams', 'payments', 'organizations'];

/** Rows that point at GridFS files: [collection, field, bucket]. */
export const FILE_REFERENCES = [
  ['violations', 'snapshotFileId', 'snapshots'],
  ['speakingRecordings', 'fileId', 'recordings'],
  ['voiceInterviewResponses', 'fileId', 'recordings'],
];

async function checkBucket(db, bucket, ids) {
  const missing = [];
  const incomplete = [];
  const unique = [...new Map(ids.map((id) => [String(id), id])).values()];
  for (let i = 0; i < unique.length; i += 500) {
    const batch = unique.slice(i, i + 500);
    const files = await db.collection(`${bucket}.files`).find({ _id: { $in: batch } }).project({ length: 1, chunkSize: 1 }).toArray();
    const found = new Map(files.map((f) => [String(f._id), f]));
    for (const id of batch) if (!found.has(String(id))) missing.push(String(id));
    const chunks = await db.collection(`${bucket}.chunks`).aggregate([
      { $match: { files_id: { $in: files.map((f) => f._id) } } },
      { $group: { _id: '$files_id', n: { $sum: 1 } } },
    ]).toArray();
    const have = new Map(chunks.map((c) => [String(c._id), c.n]));
    for (const f of files) {
      const expected = f.length ? Math.ceil(f.length / f.chunkSize) : 0;
      if ((have.get(String(f._id)) ?? 0) !== expected) incomplete.push(String(f._id));
    }
  }
  return { checked: unique.length, missing, incomplete };
}

export async function verifyRestore(db) {
  const present = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  const counts = {};
  for (const name of [...CORE_COLLECTIONS, ...FILE_REFERENCES.map(([c]) => c)]) {
    if (present.has(name)) counts[name] = await db.collection(name).estimatedDocumentCount();
  }
  const missingCollections = CORE_COLLECTIONS.filter((c) => !present.has(c));

  const byBucket = {};
  for (const [collection, field, bucket] of FILE_REFERENCES) {
    if (!present.has(collection)) continue;
    const rows = await db.collection(collection).find({ [field]: { $ne: null } }).project({ [field]: 1 }).toArray();
    (byBucket[bucket] ??= []).push(...rows.map((r) => r[field]));
  }
  const files = {};
  for (const [bucket, ids] of Object.entries(byBucket)) files[bucket] = await checkBucket(db, bucket, ids);

  const ok = !missingCollections.length && Object.values(files).every((f) => !f.missing.length && !f.incomplete.length);
  return { ok, counts, missingCollections, files };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const uri = arg('uri', process.env.MONGODB_URI);
  const dbName = arg('db', process.env.MONGODB_DB || 'recruitix');
  if (!uri) {
    console.error('Give --uri or set MONGODB_URI.');
    process.exit(2);
  }
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 }).connect();
  try {
    const report = await verifyRestore(client.db(dbName));
    console.log(`Database: ${dbName}`);
    for (const [name, n] of Object.entries(report.counts)) console.log(`  ${name.padEnd(26)} ${n}`);
    if (report.missingCollections.length) console.log(`Missing collections: ${report.missingCollections.join(', ')}`);
    for (const [bucket, f] of Object.entries(report.files)) {
      console.log(`GridFS ${bucket}: ${f.checked} referenced, ${f.missing.length} missing, ${f.incomplete.length} incomplete`);
      for (const id of f.missing.slice(0, 20)) console.log(`  missing ${id}`);
      for (const id of f.incomplete.slice(0, 20)) console.log(`  incomplete ${id}`);
    }
    console.log(report.ok ? 'RESTORE OK' : 'RESTORE CHECK FAILED');
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    await client.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
