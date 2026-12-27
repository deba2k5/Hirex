import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { SESSION_COLLECTIONS, deleteCandidateData, deleteSessionData } from '../lib/deletion.js';

const get = (row, path) => path.split('.').reduce((v, k) => v?.[k], row);
const matches = (row, filter) => Object.entries(filter).every(([k, v]) => (v?.$ne !== undefined ? get(row, k) !== v.$ne : String(get(row, k)) === String(v)));
const cursor = (rows) => ({ project: () => cursor(rows), toArray: async () => rows });

function fakeDb(data) {
  return {
    collection: (name) => {
      data[name] ??= [];
      const remove = async (filter) => { data[name] = data[name].filter((row) => !matches(row, filter)); };
      return { find: (filter) => cursor(data[name].filter((row) => matches(row, filter))), deleteMany: remove, deleteOne: remove };
    },
  };
}
function fakeBucket(files, error) {
  return {
    files,
    find: (filter) => cursor(files.filter((f) => matches(f, filter))),
    delete: async (id) => {
      if (error) throw error;
      const i = files.findIndex((f) => String(f._id) === String(id));
      if (i < 0) throw new Error(`File not found for id ${id}`);
      files.splice(i, 1);
    },
  };
}
const seed = (session) => Object.fromEntries(SESSION_COLLECTIONS.map((name) => [name, [{ sessionId: session._id }]]));

test('deleting a candidate removes code, assistant chats, mail and orphaned files, and nobody else\'s data', async () => {
  const me = { _id: new ObjectId() };
  const other = { _id: new ObjectId() };
  const mine = { _id: new ObjectId(), userId: me._id };
  const theirs = { _id: new ObjectId(), userId: other._id };
  const data = seed(mine);
  for (const [name, rows] of Object.entries(seed(theirs))) data[name].push(...rows);
  Object.assign(data, {
    examSessions: [mine, theirs],
    users: [{ ...me, role: 'candidate' }, { ...other, role: 'candidate' }],
    faceEmbeddings: [{ userId: me._id }, { userId: other._id }],
    mailOutbox: [{ userId: me._id }, { userId: other._id }],
    payments: [{ userId: me._id, status: 'paid' }, { userId: me._id, status: 'created' }],
  });
  const recordings = fakeBucket([{ _id: new ObjectId(), metadata: { sessionId: mine._id } }, { _id: new ObjectId(), metadata: { sessionId: theirs._id } }]);

  assert.equal(await deleteCandidateData(fakeDb(data), me, { snapshots: fakeBucket([]), recordings }), 1);
  assert.ok(SESSION_COLLECTIONS.includes('codeSubmissions') && SESSION_COLLECTIONS.includes('codeAssist'));
  for (const name of SESSION_COLLECTIONS) assert.deepEqual(data[name], [{ sessionId: theirs._id }], name);
  assert.deepEqual(data.examSessions, [theirs]);
  assert.deepEqual(data.payments.map((p) => p.status), ['paid']);
  for (const name of ['users', 'faceEmbeddings', 'mailOutbox']) assert.equal(data[name].length, 1, name);
  assert.equal(recordings.files.length, 1);
});

test('a file that is already gone does not block deletion; a real storage error keeps the session for a retry', async () => {
  const session = { _id: new ObjectId() };
  const data = { ...seed(session), examSessions: [session], violations: [{ sessionId: session._id, snapshotFileId: new ObjectId() }] };
  await assert.rejects(deleteSessionData(fakeDb(data), session, { snapshots: fakeBucket([], new Error('network down')), recordings: fakeBucket([]) }), /network down/);
  assert.equal(data.examSessions.length, 1);
  assert.equal(data.violations.length, 1);
  await deleteSessionData(fakeDb(data), session, { snapshots: fakeBucket([]), recordings: fakeBucket([]) });
  assert.equal(data.examSessions.length, 0);
});
