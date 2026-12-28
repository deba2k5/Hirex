// Flag review and candidate explanations, face template retention, practice resume time and the system check.
// Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { GridFSBucket, ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { countingFlags, flagDto } from '../lib/flags.js';

let api;
let buckets;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { FACE_GATE_SCHEDULED: 'off' } });
  await api.generalCompany();
  buckets = { recordings: new GridFSBucket(api.db, { bucketName: 'recordings' }), snapshots: new GridFSBucket(api.db, { bucketName: 'snapshots' }) };
});
after(async () => api?.close());

const DAY = 86_400_000;

test('flag helpers drop dismissed flags from counts and shape the reply', () => {
  assert.deepEqual(countingFlags({ sessionId: 1 }), { sessionId: 1, 'review.status': { $ne: 'dismissed' } });
  const dto = flagDto({ _id: new ObjectId(), type: 'NO_FACE', severity: 'high', message: 'm', review: { status: 'dismissed', note: 'ok', by: 'x', at: new Date() } });
  assert.equal(dto.review.status, 'dismissed');
  assert.equal(dto.review.by, undefined, 'who reviewed stays out of the reply');
  assert.equal(dto.explanation, null);
});

test('a candidate explains a flag, a recruiter dismisses it and it stops counting', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const cand = await api.candidate({ orgId: org._id });
  const other = await api.candidate({ orgId: org._id });
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, { type: 'MULTIPLE_FACES', severity: 'high', message: 'Two faces' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, { type: 'TAB_SWITCH', severity: 'warning', message: 'Left the tab' }, cand);

  const report = (await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, cand)).body.report;
  assert.equal(report.violations.length, 2);
  const [faces, tab] = report.violations;
  assert.ok(faces.id);

  const explain = (user, flagId, text) => api.call('PUT', `/api/exam/sessions/${sessionId}/flags/${flagId}/explanation`, { text }, user);
  assert.equal((await explain(cand, faces.id, '')).status, 400);
  assert.equal((await explain(cand, faces.id, 'x'.repeat(1001))).status, 400);
  assert.equal((await explain(other, faces.id, 'not mine')).status, 403);
  const explained = await explain(cand, faces.id, 'My brother walked in behind me.');
  assert.equal(explained.status, 200);
  assert.equal(explained.body.flag.explanation.text, 'My brother walked in behind me.');

  const review = (user, flagId, body) => api.call('POST', `/api/admin/flags/${flagId}/review`, body, user);
  assert.equal((await review(rec, faces.id, { decision: 'maybe' })).status, 400);
  assert.equal((await review(rec, faces.id, { decision: 'dismissed' })).status, 400, 'a dismissal needs a reason');
  assert.equal((await review(await api.recruiter(await api.org()), faces.id, { decision: 'confirmed' })).status, 404, 'another organization cannot see it');
  const dismissed = await review(rec, faces.id, { decision: 'dismissed', note: 'Family member, not help.' });
  assert.equal(dismissed.status, 200);
  assert.equal(dismissed.body.flag.review.status, 'dismissed');
  assert.equal((await review(rec, tab.id, { decision: 'confirmed' })).status, 200);

  assert.equal((await explain(cand, faces.id, 'changed my mind')).status, 409, 'locked once reviewed');

  const overview = (await api.call('GET', '/api/admin/overview', undefined, rec)).body;
  const row = JSON.stringify(overview).includes(sessionId) ? overview : null;
  assert.ok(row, 'the session is listed');
  const findSession = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.id === sessionId && 'violations' in node) return node;
    for (const v of Object.values(node)) { const hit = findSession(v); if (hit) return hit; }
    return null;
  };
  assert.equal(findSession(overview).violations, 1, 'only the confirmed flag counts');

  const after = (await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, rec)).body.report.violations;
  assert.equal(after.find((f) => f.id === faces.id).explanation.text, 'My brother walked in behind me.');
  const trail = (await api.call('GET', '/api/admin/audit?action=flag.dismissed', undefined, rec)).body.events;
  assert.equal(trail.length, 1);
});

test('a resumed practice session reports when its current round started', dbTest, async () => {
  const cand = await api.candidate();
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  const startedAt = new Date(Date.now() - 7 * 60_000);
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(sessionId) }, { $set: { startedAt }, $unset: { roundStartedAt: '' } });
  const resumed = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  assert.equal(resumed.body.sessionId, sessionId);
  const session = (await api.call('GET', `/api/exam/sessions/${sessionId}`, undefined, cand)).body;
  const dto = session.session ?? session;
  assert.equal(new Date(dto.roundStartedAt).getTime(), startedAt.getTime(), 'falls back to the session start');
});

test('face templates expire after the retention period, never during an open attempt', dbTest, async () => {
  const { runRetention } = await import('../lib/retention.js');
  const org = await api.org();
  const rec = await api.recruiter(org);
  assert.equal((await api.call('PUT', '/api/org/retention', { faceDays: 0 }, rec)).status, 400);
  const put = await api.call('PUT', '/api/org/retention', { recordingsDays: null, snapshotsDays: null, faceDays: 30 }, rec);
  assert.equal(put.status, 200);
  assert.equal((await api.call('GET', '/api/org/retention', undefined, rec)).body.own.faceDays, 30);

  async function enrolled({ enrolledDaysAgo, endedDaysAgo, open = false }) {
    const cand = await api.candidate({ orgId: org._id, faceEnrolled: true, enrollmentStatus: 'completed' });
    const at = new Date(Date.now() - enrolledDaysAgo * DAY);
    await api.db.collection('faceEmbeddings').insertOne({ userId: cand._id, embedding: [0.1], createdAt: at, updatedAt: at });
    if (endedDaysAgo !== undefined) await api.db.collection('examSessions').insertOne({ userId: cand._id, status: 'submitted', startedAt: at, endedAt: new Date(Date.now() - endedDaysAgo * DAY) });
    if (open) await api.db.collection('examSessions').insertOne({ userId: cand._id, status: 'in_progress', startedAt: new Date() });
    return cand;
  }
  const stale = await enrolled({ enrolledDaysAgo: 90, endedDaysAgo: 45 });
  const neverSat = await enrolled({ enrolledDaysAgo: 40 });
  const recent = await enrolled({ enrolledDaysAgo: 90, endedDaysAgo: 5 });
  const busy = await enrolled({ enrolledDaysAgo: 90, endedDaysAgo: 60, open: true });
  const outside = await api.candidate({ faceEnrolled: true });
  await api.db.collection('faceEmbeddings').insertOne({ userId: outside._id, embedding: [0.1], createdAt: new Date(Date.now() - 400 * DAY) });

  const results = await runRetention(api.db, buckets);
  const mine = results.find((r) => r.orgId === String(org._id));
  assert.equal(mine.faces, 2);
  const has = async (u) => (await api.db.collection('faceEmbeddings').countDocuments({ userId: u._id })) === 1;
  assert.equal(await has(stale), false);
  assert.equal(await has(neverSat), false);
  assert.equal(await has(recent), true, 'a recent attempt keeps it');
  assert.equal(await has(busy), true, 'an open attempt keeps it');
  assert.equal(await has(outside), true, 'no platform default, so it stays');
  const user = await api.db.collection('users').findOne({ _id: stale._id });
  assert.equal(user.enrollmentStatus, 'pending');
  assert.equal(user.faceEnrolled, false);
  assert.equal((await runRetention(api.db, buckets)).find((r) => r.orgId === String(org._id)), undefined, 'a second run removes nothing');
});

test('system check endpoints measure without caching and cap sizes', dbTest, async () => {
  const ping = await fetch(`${api.base}/api/system-check/ping`);
  assert.equal(ping.status, 200);
  assert.match(ping.headers.get('cache-control'), /no-store/);
  const down = await fetch(`${api.base}/api/system-check/download?kb=99999`);
  assert.equal((await down.arrayBuffer()).byteLength, 1024 * 1024, 'capped at 1 MB');
  const up = await fetch(`${api.base}/api/system-check/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(200 * 1024) });
  assert.equal((await up.json()).bytes, 200 * 1024);
  const tooBig = await fetch(`${api.base}/api/system-check/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(1100 * 1024) });
  assert.equal(tooBig.status, 413);
});
