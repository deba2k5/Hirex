// Consent, data export, deletion and retention (#17), and exam accommodations (#16), through the real routes.
// Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { GridFSBucket, ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { hashPassword } from '../lib/passwords.js';
import { NOTICES } from '../lib/consent.js';

let api;
let company;
let buckets;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { FACE_GATE_SCHEDULED: 'off' } });
  company = await api.generalCompany();
  buckets = { recordings: new GridFSBucket(api.db, { bucketName: 'recordings' }), snapshots: new GridFSBucket(api.db, { bucketName: 'snapshots' }) };
});
after(async () => api?.close());

const MIN = 60_000;
const DAY = 86_400_000;
const consent = (user, notice, choice = 'accepted', version = NOTICES[notice].version) => api.call('POST', '/api/privacy/consent', { notice, version, choice }, user);
const face = Array.from({ length: 128 }, (_, i) => i / 1000);
const upload = (bucket, bytes, metadata) => new Promise((resolve, reject) => {
  const s = bucket.openUploadStream('f', { metadata });
  s.end(Buffer.from(bytes), (err) => (err ? reject(err) : resolve(s.id)));
});

test('notices are versioned; face data, recordings and snapshots are stored only with consent', dbTest, async () => {
  const notices = await api.call('GET', '/api/privacy/notices');
  assert.deepEqual(Object.keys(notices.body.notices).sort(), ['camera', 'face_enrollment', 'microphone', 'recording']);

  const cand = await api.candidate();
  const enroll = await api.call('POST', '/api/face/enroll', { embedding: face }, cand);
  assert.equal(enroll.status, 428);
  assert.equal(enroll.body.notice, 'face_enrollment');
  assert.equal((await consent(cand, 'face_enrollment', 'accepted', 'old-version')).status, 409, 'a choice counts only for the text shown');
  assert.equal((await consent(cand, 'face_enrollment')).status, 201);
  assert.equal((await api.call('POST', '/api/face/enroll', { embedding: face }, cand)).status, 200);

  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand);
  const media = { questionId: String(new ObjectId()), mediaBase64: 'AAAA', contentType: 'video/webm' };
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, media, cand)).status, 428);
  await consent(cand, 'recording');
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, media, cand)).status, 201);

  const flag = { type: 'NO_FACE', severity: 'warning', message: 'nobody in view', snapshotBase64: 'AAAA' };
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, flag, cand);
  const sid = new ObjectId(sessionId);
  assert.equal((await api.db.collection('violations').findOne({ sessionId: sid })).snapshotFileId, null, 'no snapshot without camera consent');
  await consent(cand, 'camera');
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, flag, cand);
  assert.ok((await api.db.collection('violations').find({ sessionId: sid }).toArray()).some((v) => v.snapshotFileId), 'stored once consented');

  await consent(cand, 'recording', 'declined');
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, media, cand)).status, 428, 'withdrawing stops new recordings');
  const state = await api.call('GET', '/api/privacy/consent', undefined, cand);
  assert.equal(state.body.consent.recording.choice, 'declined');
  assert.equal(state.body.consent.camera.current, true);
});

test('a candidate exports everything about them, and only their own files', dbTest, async () => {
  const cand = await api.candidate({ passwordHash: await hashPassword('secret123') });
  const other = await api.candidate();
  await consent(cand, 'recording');
  await consent(cand, 'camera');
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand);
  const sid = new ObjectId(sessionId);
  await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, { questionId: String(new ObjectId()), mediaBase64: Buffer.from('my-video').toString('base64'), contentType: 'video/webm' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, { type: 'NO_FACE', severity: 'warning', message: 'm', snapshotBase64: 'AAAA' }, cand);
  await api.db.collection('codeAssist').insertOne({ sessionId: sid, userId: cand._id, messages: [{ role: 'user', content: 'hint please' }] });
  await api.db.collection('candidateCvs').insertOne({ sessionId: sid, userId: cand._id, text: 'My CV' });
  await api.db.collection('examResponses').insertOne({ sessionId: sid, questionId: new ObjectId(), answer: 'my answer', score: 1 });

  const exp = await api.call('GET', '/api/privacy/export', undefined, cand);
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-disposition'), /hirex-my-data-/);
  const data = exp.body;
  assert.equal(data.account.passwordHash, undefined);
  assert.equal(data.answers[0].answer, 'my answer');
  assert.equal(data.assistantChats.length, 1);
  assert.equal(data.cvs[0].text, 'My CV');
  assert.equal(data.proctoringFlags.length, 1);
  assert.equal(data.consent.length, 2);
  assert.equal(data.files.recordings.length, 1);
  assert.equal(data.files.snapshots.length, 1);

  const own = await fetch(`${api.base}${data.files.recordings[0].download}`, { headers: { authorization: `Bearer ${api.token(cand)}` } });
  assert.equal(own.status, 200);
  assert.equal(await own.text(), 'my-video');
  assert.equal((await api.call('GET', data.files.recordings[0].download, undefined, other)).status, 404);
  assert.equal((await api.call('GET', data.files.snapshots[0].download, undefined, other)).status, 404);
  assert.equal((await api.call('GET', '/api/privacy/export', undefined, api.platformAdmin)).status, 403);
});

test('self-service deletion needs the password, removes everything, and says what was kept and why', dbTest, async () => {
  const org = await api.org();
  const cand = await api.candidate({ orgId: org._id, passwordHash: await hashPassword('secret123') });
  await consent(cand, 'recording');
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, { questionId: String(new ObjectId()), mediaBase64: 'AAAA', contentType: 'video/webm' }, cand);
  await api.db.collection('payments').insertMany([
    { userId: cand._id, orderId: `o_${new ObjectId()}`, status: 'paid', amount: 100 },
    { userId: cand._id, orderId: `o_${new ObjectId()}`, status: 'created', amount: 100 },
  ]);

  assert.equal((await api.call('POST', '/api/privacy/delete', { password: 'wrong' }, cand)).status, 401);
  const r = await api.call('POST', '/api/privacy/delete', { password: 'secret123' }, cand);
  assert.equal(r.status, 200);
  assert.equal(r.body.deleted, true);
  assert.ok(r.body.retained.some((x) => /paid payment/.test(x.record) && x.reason));
  for (const [name, filter] of [['users', { _id: cand._id }], ['examSessions', { userId: cand._id }], ['consentRecords', { userId: cand._id }], ['speakingRecordings', { userId: cand._id }]]) {
    assert.equal(await api.db.collection(name).countDocuments(filter), 0, name);
  }
  assert.equal(await api.db.collection('recordings.files').countDocuments({ 'metadata.sessionId': new ObjectId(sessionId) }), 0);
  assert.deepEqual((await api.db.collection('payments').find({ userId: cand._id }).toArray()).map((p) => p.status), ['paid']);
  const rec = await api.recruiter(org);
  const trail = (await api.call('GET', '/api/admin/audit?action=candidate.self_delete', undefined, rec)).body.events;
  assert.equal(trail.length, 1);
  assert.equal(trail[0].target.id, String(cand._id));
});

test('retention purges old recordings and snapshots per organization, once, and audits it', dbTest, async () => {
  const { runRetention } = await import('../lib/retention.js');
  const orgA = await api.org();
  const orgB = await api.org();
  const recA = await api.recruiter(orgA);
  assert.equal((await api.call('PUT', '/api/org/retention', { recordingsDays: 0 }, recA)).status, 400);
  assert.equal((await api.call('PUT', '/api/org/retention', { recordingsDays: 30, snapshotsDays: 7 }, recA)).status, 200);

  async function attempt(orgId, endedDaysAgo) {
    const cand = await api.candidate({ orgId });
    const sessionId = new ObjectId();
    await api.db.collection('examSessions').insertOne({ _id: sessionId, userId: cand._id, status: 'submitted', endedAt: new Date(Date.now() - endedDaysAgo * DAY) });
    const rec = await upload(buckets.recordings, 'video', { sessionId });
    const snap = await upload(buckets.snapshots, 'jpeg');
    await api.db.collection('speakingRecordings').insertOne({ sessionId, userId: cand._id, fileId: rec });
    await api.db.collection('violations').insertOne({ sessionId, userId: cand._id, snapshotFileId: snap, type: 'NO_FACE' });
    return { sessionId, rec, snap };
  }
  const old = await attempt(orgA._id, 40);
  const recent = await attempt(orgA._id, 10);
  const fresh = await attempt(orgA._id, 1);
  const elsewhere = await attempt(orgB._id, 400);

  const results = await runRetention(api.db, buckets);
  const a = results.find((r) => r.orgId === String(orgA._id));
  assert.deepEqual({ recordings: a.recordings, snapshots: a.snapshots, faces: a.faces }, { recordings: 1, snapshots: 2, faces: 0 });
  const exists = async (bucket, id) => (await api.db.collection(`${bucket}.files`).countDocuments({ _id: id })) === 1;
  assert.equal(await exists('recordings', old.rec), false);
  assert.equal(await exists('snapshots', old.snap), false);
  assert.equal(await exists('recordings', recent.rec), true, 'recordings are kept 30 days');
  assert.equal(await exists('snapshots', recent.snap), false, 'snapshots only 7');
  assert.equal(await exists('recordings', fresh.rec), true);
  assert.equal(await exists('snapshots', fresh.snap), true);
  assert.equal(await exists('recordings', elsewhere.rec), true, 'another organization without a setting is untouched');
  assert.equal((await api.db.collection('speakingRecordings').findOne({ sessionId: old.sessionId })).fileId, null);

  assert.deepEqual(await runRetention(api.db, buckets), [], 'a second run finds nothing more');
  const trail = (await api.call('GET', '/api/admin/audit?action=retention.purge', undefined, recA)).body.events;
  assert.equal(trail.length, 1);
  assert.deepEqual(trail[0].after, { recordings: 1, snapshots: 2, faces: 0, recordingsDays: 30, snapshotsDays: 7, faceDays: null });
  assert.equal((await api.call('GET', '/api/admin/audit?action=retention.purge', undefined, await api.recruiter(orgB))).body.events.length, 0);
});

test('an accommodation changes only that candidate\'s attempt, is shown before the start, and is audited', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const otherRec = await api.recruiter(await api.org());
  const helped = await api.candidate({ orgId: org._id });
  const regular = await api.candidate({ orgId: org._id });
  const outsider = await api.candidate();
  const q = { _id: new ObjectId(), companyId: company._id, round: 'scheduled', qtype: 'mcq', prompt: '2+2', options: ['3', '4'], correctAnswer: '4', points: 1 };
  await api.db.collection('questionBank').insertOne(q);
  const startAt = new Date(Date.now() - 5 * MIN);
  const exam = { _id: new ObjectId(), title: 'Final', status: 'published', orgId: org._id, startAt, durationMin: 60, audience: { mode: 'all', userIds: [] }, questionIds: [q._id], questionCount: 1, totalPoints: 1, scheduleVersion: 1, mail: {} };
  await api.db.collection('scheduledExams').insertOne(exam);
  const put = (userId, body, user = rec) => api.call('PUT', `/api/admin/exams/${exam._id}/accommodations/${userId}`, body, user);

  assert.equal((await put(helped._id, {})).status, 400);
  assert.equal((await put(helped._id, { extraMinutes: 30 }, otherRec)).status, 404);
  assert.equal((await put(outsider._id, { extraMinutes: 30 })).status, 404);
  assert.equal((await put(helped._id, { extraMinutes: 30, breakMinutes: 10, assistiveTech: true, note: 'Screen reader approved' })).status, 200);

  const mine = (await api.call('GET', '/api/scheduled/mine', undefined, helped)).body.exams[0];
  assert.deepEqual(mine.accommodation, { extraMinutes: 30, breakMinutes: 10, assistiveTech: true, note: 'Screen reader approved' });
  const end = startAt.getTime() + 60 * MIN;
  assert.equal(Date.parse(mine.myEndAt), end + 40 * MIN);
  const theirs = (await api.call('GET', '/api/scheduled/mine', undefined, regular)).body.exams[0];
  assert.equal(theirs.accommodation, null);
  assert.equal(Date.parse(theirs.myEndAt), end, 'nobody else is affected');

  const s1 = (await api.call('POST', `/api/scheduled/${exam._id}/start`, {}, helped)).body.sessionId;
  const s2 = (await api.call('POST', `/api/scheduled/${exam._id}/start`, {}, regular)).body.sessionId;
  const [helpedSession, regularSession] = await Promise.all([s1, s2].map((id) => api.db.collection('examSessions').findOne({ _id: new ObjectId(id) })));
  assert.equal(+helpedSession.deadlineAt, end + 40 * MIN);
  assert.equal(+regularSession.deadlineAt, end);

  // approved assistive technology: a hidden tab is noted, not flagged; other checks still count
  const tab = await api.call('POST', `/api/exam/sessions/${s1}/violations`, { type: 'TAB_HIDDEN', severity: 'warning', message: 'tab' }, helped);
  assert.equal(tab.body.exempt, true);
  await api.call('POST', `/api/exam/sessions/${s1}/violations`, { type: 'MULTIPLE_FACES', severity: 'critical', message: 'two people' }, helped);
  await api.call('POST', `/api/exam/sessions/${s2}/violations`, { type: 'TAB_HIDDEN', severity: 'warning', message: 'tab' }, regular);
  assert.deepEqual((await api.db.collection('violations').find({ sessionId: new ObjectId(s1) }).toArray()).map((v) => v.type), ['MULTIPLE_FACES']);
  assert.equal(await api.db.collection('violations').countDocuments({ sessionId: new ObjectId(s2), type: 'TAB_HIDDEN' }), 1, 'the default behaviour is unchanged');

  // the key stays hidden from an on-time finisher until the accommodated candidate's time is up
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(s2) }, { $set: { status: 'submitted', deadlineAt: new Date(Date.now() - 5 * MIN) } });
  const early = await api.call('GET', `/api/exam/sessions/${s2}/report`, undefined, regular);
  assert.equal(early.body.report.answersHidden, true);

  assert.equal((await api.call('DELETE', `/api/admin/exams/${exam._id}/accommodations/${helped._id}`, undefined, rec)).status, 200);
  assert.equal(+(await api.db.collection('examSessions').findOne({ _id: new ObjectId(s1) })).deadlineAt, end);
  const trail = (await api.call('GET', '/api/admin/audit', undefined, rec)).body.events.map((e) => e.action);
  assert.ok(trail.includes('accommodation.set') && trail.includes('accommodation.remove'));
});
