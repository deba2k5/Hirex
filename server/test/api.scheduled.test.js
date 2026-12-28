// Scheduled exams through the real routes: assignment, the face gate, start/resume, submission and report visibility.
// Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
let company;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { FACE_GATE_SCHEDULED: 'on' } });
  company = await api.generalCompany();
});
after(async () => api?.close());

const MIN = 60_000;
const embedding = (v) => Array.from({ length: 128 }, () => v);

async function makeExam({ org, audience = { mode: 'all', userIds: [] }, startAt = new Date(Date.now() - MIN), durationMin = 60 } = {}) {
  const _id = new ObjectId();
  const q = { _id: new ObjectId(), paperId: _id, companyId: company._id, round: 'scheduled', qtype: 'mcq', answerType: 'mcq', prompt: '2+2?', options: ['3', '4'], correctAnswer: '4', points: 2, order: 0 };
  await api.db.collection('questionBank').insertOne(q);
  const exam = { _id, title: 'Final', examType: 'general', status: 'published', orgId: org?._id ?? null, startAt, durationMin, audience, questionIds: [q._id], questionCount: 1, totalPoints: 2, scheduleVersion: 1, mail: {} };
  await api.db.collection('scheduledExams').insertOne(exam);
  return { exam, q };
}

test('only assigned candidates of the same institution see and start an exam, and only inside its window', dbTest, async () => {
  const org = await api.org();
  const mine = await api.candidate({ orgId: org._id });
  const outsider = await api.candidate();
  const { exam } = await makeExam({ org });
  const picked = await makeExam({ org, audience: { mode: 'selected', userIds: [new ObjectId()] } });
  const later = await makeExam({ org, startAt: new Date(Date.now() + 60 * MIN) });

  const list = await api.call('GET', '/api/scheduled/mine', undefined, mine);
  const ids = list.body.exams.map((e) => e.id);
  assert.ok(ids.includes(String(exam._id)));
  assert.ok(!ids.includes(String(picked.exam._id)));
  assert.equal((await api.call('GET', '/api/scheduled/mine', undefined, outsider)).body.exams.length, 0);

  assert.equal((await api.call('POST', `/api/scheduled/${exam._id}/start`, {}, outsider)).status, 404);
  assert.equal((await api.call('POST', `/api/scheduled/${picked.exam._id}/start`, {}, mine)).status, 404);
  assert.equal((await api.call('POST', `/api/scheduled/${later.exam._id}/start`, {}, mine)).body.error, 'not_open');
});

test('simultaneous starts open one attempt, which waits at the face gate until a recruiter approves it', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const otherRec = await api.recruiter(await api.org());
  const cand = await api.candidate({ orgId: org._id });
  await api.db.collection('faceEmbeddings').insertOne({ _id: cand._id, userId: cand._id, embedding: embedding(0) });
  const { exam } = await makeExam({ org });

  const starts = await Promise.all(Array.from({ length: 5 }, () => api.call('POST', `/api/scheduled/${exam._id}/start`, {}, cand)));
  const sessionIds = new Set(starts.map((s) => s.body.sessionId));
  assert.equal(sessionIds.size, 1);
  const [sessionId] = sessionIds;
  assert.equal(await api.db.collection('examSessions').countDocuments({ scheduledExamId: exam._id }), 1);
  assert.equal(starts[0].body.status, 'face_gate_pending');

  assert.equal((await api.call('GET', `/api/exam/sessions/${sessionId}/questions?round=scheduled`, undefined, cand)).status, 423, 'the paper stays closed at the gate');

  // a wrong face three times goes to review; a forged "match" also only ever goes to review
  for (let i = 0; i < 3; i++) {
    const r = await api.call('POST', `/api/exam/sessions/${sessionId}/unlock`, { embedding: embedding(1), livenessPassed: true }, cand);
    assert.equal(r.body.unlocked, false);
  }
  const held = await api.db.collection('examSessions').findOne({ _id: new ObjectId(sessionId) });
  assert.equal(held.status, 'pending_manual_review');
  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/unlock`, { embedding: 'nope' }, cand)).status, 400);

  assert.equal((await api.call('POST', `/api/admin/sessions/${sessionId}/face-approve`, {}, otherRec)).status, 404, 'another institution cannot approve');
  assert.equal((await api.call('POST', `/api/admin/sessions/${sessionId}/face-approve`, {}, rec)).status, 200);
  const questions = await api.call('GET', `/api/exam/sessions/${sessionId}/questions?round=scheduled`, undefined, cand);
  assert.equal(questions.status, 200);
  assert.equal(questions.body.questions.length, 1);
  assert.equal(questions.body.questions[0].correctAnswer ?? null, null, 'no answer key reaches the candidate');

  const rejoin = await api.call('POST', `/api/scheduled/${exam._id}/start`, {}, cand);
  assert.equal(rejoin.body.resumed, true);
  assert.equal(rejoin.body.sessionId, sessionId);
});

test('submission marks the paper once; the key stays hidden until the window closes', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const cand = await api.candidate({ orgId: org._id });
  const { exam, q } = await makeExam({ org });
  const sessionId = new ObjectId();
  await api.db.collection('examSessions').insertOne({
    _id: sessionId, userId: cand._id, scheduledExamId: exam._id, companyId: company._id, status: 'in_progress', section: 'scheduled', currentRound: 'scheduled',
    questionIds: [q._id], questionRound: 'scheduled', deadlineAt: new Date(Date.now() + 59 * MIN), faceGatePassedAt: new Date(), startedAt: new Date(), integrityScore: 100,
  });

  await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: '4' }] }, cand);
  const results = await Promise.all([1, 2].map(() => api.call('POST', `/api/exam/sessions/${sessionId}/round-score`, { round: 'scheduled' }, cand)));
  assert.ok(results.every((r) => r.status === 200 || r.status === 409));
  const done = await api.db.collection('examSessions').findOne({ _id: sessionId });
  assert.equal(done.status, 'submitted');
  assert.equal(done.scheduledPct, 100);

  const own = await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, cand);
  assert.equal(own.body.report.answersHidden, true);
  assert.deepEqual(own.body.report.questions, [], 'no per-question key while others are still writing');
  const recruiterView = await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, rec);
  assert.equal(recruiterView.body.report.questions[0].correctAnswer, '4');
  const stranger = await api.candidate();
  assert.equal((await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, stranger)).status, 403);

  assert.equal((await api.call('POST', `/api/exam/sessions/${sessionId}/responses`, { responses: [{ questionId: String(q._id), answer: '3' }] }, cand)).status, 409);
  assert.equal((await api.call('POST', `/api/scheduled/${exam._id}/start`, {}, cand)).body.error, 'already_submitted');

  await api.db.collection('examSessions').updateOne({ _id: sessionId }, { $set: { deadlineAt: new Date(Date.now() - 5 * MIN) } });
  const after = await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, cand);
  assert.equal(after.body.report.answersHidden, false);
  assert.equal(after.body.report.questions[0].correctAnswer, '4');
});

test('a recruiter manages only their own institution\'s exams', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const otherRec = await api.recruiter(await api.org());
  const { exam } = await makeExam({ org });
  assert.equal((await api.call('GET', `/api/admin/exams/${exam._id}`, undefined, rec)).status, 200);
  assert.equal((await api.call('GET', `/api/admin/exams/${exam._id}`, undefined, otherRec)).status, 404);
  assert.equal((await api.call('POST', `/api/admin/exams/${exam._id}/cancel`, { notify: false }, otherRec)).status, 404);
  assert.ok(!(await api.call('GET', '/api/admin/exams', undefined, otherRec)).body.exams.some((e) => e.id === String(exam._id)));
});
