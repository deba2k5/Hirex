// Audit trail (#18) and human review of AI-marked answers (#19) through the real routes. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
let company;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { ADMIN_EMAIL: 'owner@example.test' } });
  company = await api.generalCompany();
});
after(async () => api?.close());

const MIN = 60_000;
const examBody = (extra = {}) => ({
  title: 'Placement drive', examType: 'general', startAt: new Date(Date.now() + 24 * 60 * MIN).toISOString(), durationMin: 60, timezone: 'UTC',
  audience: { mode: 'all' }, reminder: { enabled: false }, announce: false,
  questions: [{ type: 'mcq', prompt: 'SECRET PROMPT 2+2?', options: ['3', '4'], answer: '4', points: 1 }], ...extra,
});
const events = async (user, query = '') => (await api.call('GET', `/api/admin/audit${query}`, undefined, user)).body.events;

test('exam actions are recorded after they succeed, without questions or keys', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const cand = await api.candidate({ orgId: org._id });

  assert.equal((await api.call('POST', '/api/admin/exams', examBody({ title: 'x' }), rec)).status, 400);
  assert.equal((await events(rec)).length, 0, 'a refused action leaves no event');

  const created = await api.call('POST', '/api/admin/exams', examBody({ publish: true }), rec);
  assert.equal(created.status, 201);
  const id = created.body.exam.id;
  await api.call('PUT', `/api/admin/exams/${id}`, { audience: { mode: 'selected', userIds: [String(cand._id)] } }, rec);
  await api.call('PUT', `/api/admin/exams/${id}`, { durationMin: 90 }, rec);
  await api.call('POST', `/api/admin/exams/${id}/cancel`, { notify: false }, rec);

  const list = await events(rec);
  assert.deepEqual(list.map((e) => e.action).reverse(), ['exam.create', 'exam.publish', 'exam.audience_change', 'exam.update', 'exam.cancel']);
  const audience = list.find((e) => e.action === 'exam.audience_change');
  assert.deepEqual(audience.before.audience, { mode: 'all', count: null });
  assert.deepEqual(audience.after.audience, { mode: 'selected', count: 1 });
  assert.deepEqual(list.find((e) => e.action === 'exam.update').after, { durationMin: 90 });
  for (const e of list) {
    assert.equal(e.actor.id, String(rec._id));
    assert.equal(e.actor.label, rec.email);
    assert.equal(e.target.id, id);
    assert.ok(e.requestId, 'each event carries the request id');
  }
  assert.doesNotMatch(JSON.stringify(list), /SECRET PROMPT|"4"|correct/);
});

test('team changes are recorded, and nobody can read another organization\'s trail or edit any event', dbTest, async () => {
  const orgA = await api.org();
  const orgB = await api.org();
  const recA = await api.recruiter(orgA);
  const recB = await api.recruiter(orgB);
  const added = await api.call('POST', '/api/org/recruiters', { name: 'New', email: `new_${orgA._id}@example.test`, password: 'password123' }, recA);
  await api.call('DELETE', `/api/org/recruiters/${added.body.id}`, undefined, recA);
  await api.call('POST', '/api/org/join-code', {}, recA);

  const mine = await events(recA);
  assert.deepEqual(mine.map((e) => e.action).reverse(), ['recruiter.add', 'recruiter.remove', 'org.join_code_rotate']);
  assert.doesNotMatch(JSON.stringify(mine), /password|joinCode/i);
  assert.equal((await events(recB)).length, 0);
  assert.equal((await events(recB, `?orgId=${orgA._id}`)).length, 0, 'an org filter cannot widen a recruiter\'s scope');
  assert.ok((await events(api.platformAdmin, `?orgId=${orgA._id}`)).length >= 3, 'the platform admin can read any organization');
  assert.equal((await api.call('GET', '/api/admin/audit', undefined, await api.candidate())).status, 403);

  const eventId = mine[0].id;
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal((await api.call(method, `/api/admin/audit/${eventId}`, {}, recA)).status, 404, method);
  }
  const csv = await api.call('GET', '/api/admin/audit/export.csv?action=recruiter.add', undefined, recA);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.equal(csv.body.trim().split('\r\n').length, 2);
});

/** A finished scheduled attempt with one AI-marked written answer (1/5) and one multiple-choice answer. */
async function markedAttempt(org, { windowOpen = false } = {}) {
  const cand = await api.candidate({ orgId: org._id });
  const written = { _id: new ObjectId(), companyId: company._id, round: 'scheduled', qtype: 'behavioral', answerType: 'descriptive', prompt: 'Explain hashing', correctAnswer: 'buckets, collisions, load factor', points: 5 };
  const mcq = { _id: new ObjectId(), companyId: company._id, round: 'scheduled', qtype: 'mcq', prompt: '2+2', options: ['3', '4'], correctAnswer: '4', points: 1 };
  await api.db.collection('questionBank').insertMany([written, mcq]);
  const sessionId = new ObjectId();
  await api.db.collection('examSessions').insertOne({
    _id: sessionId, userId: cand._id, section: 'scheduled', examTitle: 'Final', status: 'submitted', questionIds: [written._id, mcq._id], questionRound: 'scheduled',
    deadlineAt: new Date(Date.now() + (windowOpen ? 30 : -30) * MIN), scheduledScore: 2, scheduledPct: 33, scheduledMax: 6, endedAt: new Date(),
  });
  await api.db.collection('examResponses').insertMany([
    { sessionId, questionId: written._id, answer: 'Hash tables use buckets and handle collisions.', score: 1, aiFeedback: 'Misses load factor.' },
    { sessionId, questionId: mcq._id, answer: '4', score: 1 },
  ]);
  return { cand, sessionId, written, mcq };
}

test('a candidate asks for a review; only their institution\'s recruiter can change the score, and the AI mark is kept', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const otherRec = await api.recruiter(await api.org());
  const { cand, sessionId, written, mcq } = await markedAttempt(org);
  const ask = (body) => api.call('POST', '/api/reviews', { sessionId: String(sessionId), ...body }, cand);

  assert.equal((await ask({ questionId: String(written._id), message: 'short' })).status, 400);
  const requested = await ask({ questionId: String(written._id), message: 'I covered load factor in the second line.' });
  assert.equal(requested.status, 201);
  assert.equal((await ask({ questionId: String(written._id), message: 'Asking again for the same one.' })).status, 409);
  assert.equal((await api.call('POST', '/api/reviews', { sessionId: String(sessionId), message: 'Not my attempt at all, honestly.' }, await api.candidate())).status, 404);
  const mail = await api.db.collection('mailOutbox').find({ kind: 'review_request' }).toArray();
  assert.deepEqual(mail.map((m) => m.to), [rec.email], 'the institution\'s reviewers are told');

  // the candidate cannot reach the reviewer routes; another institution cannot see or change anything
  assert.equal((await api.call('POST', `/api/admin/reviews/sessions/${sessionId}/override`, { questionId: String(written._id), score: 5, reason: 'self-graded' }, cand)).status, 403);
  assert.equal((await api.call('GET', `/api/admin/reviews/sessions/${sessionId}`, undefined, otherRec)).status, 404);
  assert.equal((await api.call('POST', `/api/admin/reviews/sessions/${sessionId}/override`, { questionId: String(written._id), score: 5, reason: 'other institution' }, otherRec)).status, 404);
  assert.equal((await api.call('GET', '/api/admin/reviews', undefined, otherRec)).body.requests.length, 0);

  const queue = await api.call('GET', '/api/admin/reviews', undefined, rec);
  assert.equal(queue.body.open, 1);
  const view = await api.call('GET', `/api/admin/reviews/sessions/${sessionId}`, undefined, rec);
  const answer = view.body.answers.find((a) => a.questionId === String(written._id));
  assert.equal(answer.aiScore, 1);
  assert.equal(answer.aiFeedback, 'Misses load factor.');
  assert.equal(answer.keyPoints, 'buckets, collisions, load factor');
  assert.equal(view.body.answers.find((a) => a.questionId === String(mcq._id)).reviewable, false);

  const override = (body) => api.call('POST', `/api/admin/reviews/sessions/${sessionId}/override`, body, rec);
  assert.equal((await override({ questionId: String(written._id), score: 9, reason: 'Too high a mark' })).status, 400);
  assert.equal((await override({ questionId: String(mcq._id), score: 0, reason: 'Trying an MCQ' })).status, 400);
  const resolveEarly = await api.call('POST', `/api/admin/reviews/${requested.body.request.id}/resolve`, { decision: 'changed', note: 'Raised to 4 marks.' }, rec);
  assert.equal(resolveEarly.status, 409, '"changed" needs an actual change first');
  const done = await override({ questionId: String(written._id), score: 4, reason: 'Load factor is covered in line two.' });
  assert.equal(done.status, 200);
  assert.equal(done.body.session.pct, 83);

  const row = await api.db.collection('examResponses').findOne({ sessionId, questionId: written._id });
  assert.equal(row.score, 1, 'the AI mark is preserved');
  assert.equal(row.review.score, 4);
  assert.equal((await api.db.collection('examSessions').findOne({ _id: sessionId })).scheduledScore, 5);

  const report = await api.call('GET', `/api/exam/sessions/${sessionId}/report`, undefined, cand);
  const q = report.body.report.questions.find((x) => x.id === String(written._id));
  assert.equal(q.autoScore, 1);
  assert.equal(q.reviewedScore, 4);
  assert.equal(q.score, 4);
  assert.equal(report.body.report.score, 5);

  assert.equal((await api.call('POST', `/api/admin/reviews/${requested.body.request.id}/resolve`, { decision: 'changed', note: 'Raised to 4 marks.' }, rec)).status, 200);
  assert.equal((await api.call('POST', `/api/admin/reviews/${requested.body.request.id}/resolve`, { decision: 'upheld', note: 'Again, again.' }, rec)).status, 409);
  const mine = await api.call('GET', `/api/reviews?sessionId=${sessionId}`, undefined, cand);
  assert.equal(mine.body.requests[0].status, 'resolved');
  assert.equal(mine.body.requests[0].decision, 'changed');

  const trail = await events(rec);
  const scoreEvent = trail.find((e) => e.action === 'score.override');
  assert.deepEqual(scoreEvent.before, { score: 1, aiScore: 1 });
  assert.equal(scoreEvent.after.score, 4);
  assert.ok(trail.some((e) => e.action === 'review.resolve'));
  assert.doesNotMatch(JSON.stringify(trail), /Hash tables use buckets/, 'no answer text in the trail');
});

test('no review while others are still writing the exam', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const { cand, sessionId, written } = await markedAttempt(org, { windowOpen: true });
  assert.equal((await api.call('POST', '/api/reviews', { sessionId: String(sessionId), message: 'Please look again at this.' }, cand)).status, 409);
  assert.equal((await api.call('POST', `/api/admin/reviews/sessions/${sessionId}/override`, { questionId: String(written._id), score: 3, reason: 'Too early to regrade' }, rec)).status, 409);
});
