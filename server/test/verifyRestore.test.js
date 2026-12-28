// Needs a real MongoDB: TEST_MONGODB_URI=mongodb://localhost:27017 npm test (skipped without it).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { GridFSBucket, MongoClient, ObjectId } from 'mongodb';
import { CORE_COLLECTIONS, verifyRestore } from '../../scripts/verify-restore.mjs';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'TEST_MONGODB_URI is not set' };
let client;
let db;

const upload = (bucketName, bytes) => new Promise((resolve, reject) => {
  const s = new GridFSBucket(db, { bucketName, chunkSizeBytes: 4 }).openUploadStream('f');
  s.end(Buffer.from(bytes), (err) => (err ? reject(err) : resolve(s.id)));
});

before(async () => {
  if (!uri) return;
  client = await new MongoClient(uri).connect();
  db = client.db(`hirex_test_${new ObjectId()}`);
  for (const name of CORE_COLLECTIONS) await db.createCollection(name);
});
after(async () => {
  if (db) await db.dropDatabase();
  await client?.close();
});

test('a complete restore passes, and missing or truncated media fails', opts, async () => {
  const snap = await upload('snapshots', 'jpeg-bytes');
  const rec = await upload('recordings', 'webm-bytes-long');
  await db.collection('violations').insertMany([{ snapshotFileId: snap }, { snapshotFileId: null }]);
  await db.collection('voiceInterviewResponses').insertOne({ fileId: rec });
  let report = await verifyRestore(db);
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.files.snapshots.checked, 1);

  const gone = new ObjectId();
  await db.collection('speakingRecordings').insertOne({ fileId: gone });
  await db.collection('recordings.chunks').deleteOne({ files_id: rec, n: 0 });
  report = await verifyRestore(db);
  assert.equal(report.ok, false);
  assert.deepEqual(report.files.recordings.missing, [String(gone)]);
  assert.deepEqual(report.files.recordings.incomplete, [String(rec)]);
});

test('a restore without the core collections fails', opts, async () => {
  const empty = client.db(`hirex_test_${new ObjectId()}`);
  try {
    const report = await verifyRestore(empty);
    assert.equal(report.ok, false);
    assert.deepEqual(report.missingCollections, CORE_COLLECTIONS);
  } finally {
    await empty.dropDatabase();
  }
});
