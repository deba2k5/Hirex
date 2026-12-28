// Practice sessions, free-trial limits, answer writes, code judging and recordings through the real routes.
// Needs TEST_MONGODB_URI. Judge0 is the fake in support/harness.js.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
let company;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
  company = await api.generalCompany();
});
after(async () => api?.close());

/** Consent to every notice, as the candidate app asks before recording (needed once #46's consent checks are in). */
const consentAll = (user) => api.db.collection('consentRecords').insertMany(['camera', 'microphone', 'recording', 'face_enrollment']
  .map((notice) => ({ userId: user._id, notice, version: '2026-12-28', choice: 'accepted', at: new Date() })));

const mcq = (round, extra = {}) => ({ _id: new ObjectId(), companyId: company._id, round, qtype: 'mcq', prompt: 'Pick B', options: ['A', 'B'], correctAnswer: 'B', points: 1, ...extra });

test('a free-trial candidate gets one attempt per section; Pro retakes freely', dbTest, async () => {
  const cand = await api.candidate({ freeTrial: true });
  const first = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  assert.equal(first.status, 201);
  const resumed = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  assert.equal(resumed.body.sessionId, first.body.sessionId, 'an open attempt is resumed, not counted twice');
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(first.body.sessionId) }, { $set: { status: 'submitted' } });
  const again = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  assert.equal(again.status, 402);
  assert.equal(again.body.error, 'upgrade_required');
  assert.equal((await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand)).status, 201, 'other sections are still free');

  const pro = await api.candidate({ freeTrial: true, proUntil: new Date(Date.now() + 86_400_000) });
  const a = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, pro);
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(a.body.sessionId) }, { $set: { status: 'submitted' } });
  assert.equal((await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, pro)).status, 201);
});

test('simultaneous first attempts on the trial open a single session', dbTest, async () => {
  const cand = await api.candidate({ freeTrial: true });
  const results = await Promise.all(Array.from({ length: 6 }, () => api.call('POST', '/api/exam/sessions', { section: 'ai_technical' }, cand)));
  assert.ok(results.every((r) => r.status === 200 || r.status === 201), JSON.stringify(results.map((r) => r.status)));
  assert.equal(new Set(results.map((r) => r.body.sessionId)).size, 1);
  assert.equal(await api.db.collection('examSessions').countDocuments({ userId: cand._id, section: 'ai_technical' }), 1);
});

test('an invalid section is refused', dbTest, async () => {
  const cand = await api.candidate();
  assert.equal((await api.call('POST', '/api/exam/sessions', { section: 'astrology' }, cand)).status, 400);
});

test('scores come from the server, writes stop once a session is submitted, and others cannot write', dbTest, async () => {
  const cand = await api.candidate();
  const q = mcq('aptitude');
  await api.db.collection('questionBank').insertOne(q);
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'aptitude' }, cand);
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(sessionId) }, { $set: { questionIds: [q._id], questionRound: 'aptitude' } });

  const save = await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: 'A', score: 999 }] }, cand);
  assert.equal(save.status, 200);
  const row = await api.db.collection('examResponses').findOne({ sessionId: new ObjectId(sessionId), questionId: q._id });
  assert.equal(row.score, 0, 'a browser-sent score is ignored');

  const intruder = await api.candidate();
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: 'B' }] }, intruder)).status, 403);

  await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: 'B' }] }, cand);
  const scored = await api.call('POST', `/api/exam/sessions/${sessionId}/round-score`, { round: 'aptitude' }, cand);
  assert.equal(scored.status, 200);
  const session = await api.db.collection('examSessions').findOne({ _id: new ObjectId(sessionId) });
  assert.equal(session.status, 'submitted');
  assert.equal(session.aptitudePct, 100);

  const late = await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: 'A' }] }, cand);
  assert.equal(late.status, 409);
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/round-score`, { round: 'aptitude' }, cand)).status, 409, 'no second scoring');
});

test('code is judged only for questions on the session\'s own paper, and only while it is open', dbTest, async () => {
  const cand = await api.candidate();
  const own = { _id: new ObjectId(), companyId: company._id, round: 'coding1', qtype: 'coding', prompt: 'Double it', description: 'd', examples: [{ input: '2', output: '4' }], points: 10 };
  const foreign = { ...own, _id: new ObjectId(), prompt: 'Someone else\'s paper' };
  await api.db.collection('questionBank').insertMany([own, foreign]);
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'coding1' }, cand);
  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(sessionId) }, { $set: { questionIds: [own._id], questionRound: 'coding1' } });

  const judge = (questionId, code) => api.call('POST', '/api/code/judge', { sessionId, questionId: String(questionId), language: 'Python', code }, cand);
  const ok = await judge(own._id, '2 => 4');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.passed, 1);
  assert.equal((await judge(own._id, '2 => 5')).body.passed, 0);
  assert.equal((await judge(own._id, 'COMPILE_ERROR')).body.results[0].status, 'Compilation Error');

  assert.equal((await judge(foreign._id, '2 => 4')).status, 404, 'another paper\'s tests cannot be probed');
  const other = await api.candidate();
  assert.equal((await api.call('POST', '/api/code/judge', { sessionId, questionId: String(own._id), language: 'Python', code: 'x' }, other)).status, 404);

  await api.db.collection('examSessions').updateOne({ _id: new ObjectId(sessionId) }, { $set: { status: 'submitted' } });
  assert.equal((await judge(own._id, '2 => 4')).status, 409);
  assert.ok(api.outbound.every((u) => u.startsWith('http://judge0.test/')), 'no real runner was called');
});

test('recording uploads with a malformed question id are refused before anything is stored', dbTest, async () => {
  const cand = await api.candidate();
  await consentAll(cand);
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand);
  const media = Buffer.from('fake-webm').toString('base64');
  for (const path of ['speaking-recordings', 'voice-recordings']) {
    const contentType = path === 'speaking-recordings' ? 'video/webm' : 'audio/webm';
    const r = await api.call('POST', `/api/exam/sessions/${sessionId}/${path}`, { questionId: 'bad-id', mediaBase64: media, contentType }, cand);
    assert.equal(r.status, 400, path);
  }
  assert.equal(await api.db.collection('recordings.files').countDocuments({}), 0);

  const wrongType = await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, { questionId: String(new ObjectId()), mediaBase64: media, contentType: 'text/html' }, cand);
  assert.equal(wrongType.status, 400);
  const good = await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, { questionId: String(new ObjectId()), mediaBase64: media, contentType: 'video/webm' }, cand);
  assert.equal(good.status, 201);
  assert.equal(await api.db.collection('recordings.files').countDocuments({}), 1);
});

test('deleting a candidate removes their sessions, answers and recordings', dbTest, async () => {
  const cand = await api.candidate();
  await consentAll(cand);
  const { body: { sessionId } } = await api.call('POST', '/api/exam/sessions', { section: 'english' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/speaking-recordings`, { questionId: String(new ObjectId()), mediaBase64: 'AAAA', contentType: 'video/webm' }, cand);
  await api.call('POST', `/api/exam/sessions/${sessionId}/violations`, { type: 'tab', severity: 'warning', message: 'left the tab', snapshotBase64: 'AAAA' }, cand);
  const sid = new ObjectId(sessionId);
  assert.equal(await api.db.collection('speakingRecordings').countDocuments({ sessionId: sid }), 1);

  const r = await api.call('DELETE', `/api/admin/candidates/${cand._id}`, undefined, api.platformAdmin);
  assert.equal(r.status, 200);
  assert.equal(r.body.sessionsDeleted, 1);
  for (const name of ['examSessions', 'speakingRecordings', 'violations']) {
    assert.equal(await api.db.collection(name).countDocuments(name === 'examSessions' ? { _id: sid } : { sessionId: sid }), 0, name);
  }
  assert.equal(await api.db.collection('recordings.files').countDocuments({ 'metadata.sessionId': sid }), 0);
  assert.equal(await api.db.collection('users').countDocuments({ _id: cand._id }), 0);
});
