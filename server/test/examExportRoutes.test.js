// Route-level checks for the results export and the calendar download. They need a real MongoDB:
//   TEST_MONGODB_URI=mongodb://localhost:27017 npm test
// A throwaway database is used and dropped afterwards. Without the variable they are skipped.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import jwt from 'jsonwebtoken';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'TEST_MONGODB_URI is not set' };
const DAY = 86_400_000;
let server;
let base;
let db;
let closeDb;

const orgA = { _id: new ObjectId(), name: 'A', joinCode: `A${new ObjectId()}`.slice(0, 10), seats: 10, validUntil: new Date(Date.now() + 30 * DAY) };
const orgB = { _id: new ObjectId(), name: 'B', joinCode: `B${new ObjectId()}`.slice(0, 10), seats: 10, validUntil: new Date(Date.now() + 30 * DAY) };
const recA = { _id: new ObjectId(), email: 'rec-a@example.test', role: 'recruiter', orgId: orgA._id };
const recB = { _id: new ObjectId(), email: 'rec-b@example.test', role: 'recruiter', orgId: orgB._id };
const candA = { _id: new ObjectId(), email: 'asha@example.test', displayName: '=HYPERLINK("http://evil")', role: 'candidate', orgId: orgA._id, department: 'CSE' };
const candA2 = { _id: new ObjectId(), email: 'ravi@example.test', displayName: 'Ravi', role: 'candidate', orgId: orgA._id, department: 'ECE' };
const candB = { _id: new ObjectId(), email: 'mina@example.test', displayName: 'Mina', role: 'candidate', orgId: orgB._id };
const examA = {
  _id: new ObjectId(), title: 'Final round', status: 'published', orgId: orgA._id, startAt: new Date(Date.now() + DAY), durationMin: 60,
  scheduleVersion: 1, audience: { mode: 'all', userIds: [] }, questionIds: [], totalPoints: 10, portalUrl: 'https://portal.example.test',
};

const token = (u) => jwt.sign({ sub: String(u._id), role: u.role, ...(u.orgId && u.role === 'recruiter' ? { org: String(u.orgId) } : {}) }, process.env.JWT_SECRET);
const get = (path, user) => fetch(`${base}${path}`, { headers: user ? { Authorization: `Bearer ${token(user)}` } : {} });

before(async () => {
  if (!uri) return;
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = `hirex_test_${new ObjectId()}`;
  process.env.JWT_SECRET ||= 'test-secret';
  delete process.env.APP_URL;
  const { getDb, closeDb: close } = await import('../db.js');
  closeDb = close;
  db = await getDb();
  await db.collection('organizations').insertMany([orgA, orgB]);
  await db.collection('users').insertMany([recA, recB, candA, candA2, candB]);
  await db.collection('scheduledExams').insertOne(examA);
  await db.collection('examSessions').insertOne({ _id: new ObjectId(), userId: candA._id, scheduledExamId: examA._id, status: 'submitted', scheduledScore: 8, scheduledMax: 10, scheduledPct: 80, integrityScore: 95, startedAt: new Date(), endedAt: new Date() });
  const { default: app } = await import('../app.js');
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.close();
  if (db) await db.dropDatabase();
  await closeDb?.();
});

test('a recruiter exports their own exam, filtered like the portal', opts, async () => {
  const all = await get(`/api/admin/exams/${examA._id}/results.csv`, recA);
  assert.equal(all.status, 200);
  assert.match(all.headers.get('content-type'), /text\/csv/);
  assert.match(all.headers.get('content-disposition'), /Final_round-results-\d{8}T\d{4}Z\.csv/);
  assert.equal(all.headers.get('x-row-count'), '2');
  const bytes = Buffer.from(await all.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM for Excel');
  const text = bytes.subarray(3).toString('utf8');
  assert.match(text, /^Name,Email/);
  assert.match(text, /"'=HYPERLINK\(""http:\/\/evil""\)"/, 'formula is neutralised');
  assert.doesNotMatch(text, /mina@example\.test/, 'no other organization\'s candidates');

  const filtered = await get(`/api/admin/exams/${examA._id}/results.csv?status=not_started&q=ece`, recA);
  assert.equal(filtered.headers.get('x-row-count'), '1');
  assert.match(await filtered.text(), /ravi@example\.test/);
});

test('another organization\'s exam cannot be exported', opts, async () => {
  assert.equal((await get(`/api/admin/exams/${examA._id}/results.csv`, recB)).status, 404);
  assert.equal((await get(`/api/admin/exams/${examA._id}/results.csv`, candA)).status, 403);
  assert.equal((await get(`/api/admin/exams/${examA._id}/results.csv`)).status, 401);
  assert.equal((await get('/api/admin/exams/not-an-id/results.csv', recA)).status, 400);
});

test('an assigned candidate downloads the latest calendar event; others cannot', opts, async () => {
  const res = await get(`/api/scheduled/${examA._id}/calendar.ics`, candA);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/calendar/);
  const ics = await res.text();
  assert.match(ics, /STATUS:CONFIRMED/);
  assert.match(ics, /URL:https:\/\/portal\.example\.test\r\n/);
  assert.doesNotMatch(ics, /Bearer|eyJ/, 'no token in the event');
  assert.equal((await get(`/api/scheduled/${examA._id}/calendar.ics`, candB)).status, 404);

  await db.collection('scheduledExams').updateOne({ _id: examA._id }, { $set: { status: 'cancelled' } });
  const off = await (await get(`/api/scheduled/${examA._id}/calendar.ics`, candA)).text();
  assert.match(off, /STATUS:CANCELLED/);
  assert.match(off, /SEQUENCE:1/);
});
