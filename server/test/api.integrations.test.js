// Integrations through the real routes: API keys, the ATS API (#22), the MCP server (#13, #14) and signed
// webhooks (#22). A fake receiver stands in for the ATS. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { drainWebhooks, verifySignature, webhookUrlProblem } from '../lib/webhooks.js';

let api;
let company;
const HOOKS = 'https://hooks.example.test';
const received = []; // { url, headers, body }
let receiverStatus = 200;

before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
  company = await api.generalCompany();
  const inner = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith(HOOKS)) return inner(input, init);
    received.push({ url, headers: init.headers, body: init.body });
    return new Response('ok', { status: receiverStatus });
  };
});
after(async () => api?.close());

const MIN = 60_000;
async function setup() {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const cand = await api.candidate({ orgId: org._id, displayName: 'Asha Rao' });
  const q = { _id: new ObjectId(), companyId: company._id, round: 'scheduled', qtype: 'mcq', prompt: 'SECRET 2+2', options: ['3', '4'], correctAnswer: '4', points: 2 };
  const exam = { _id: new ObjectId(), title: 'Final', status: 'published', orgId: org._id, startAt: new Date(Date.now() - MIN), durationMin: 60, audience: { mode: 'all', userIds: [] }, questionIds: [q._id], questionCount: 1, totalPoints: 2, scheduleVersion: 1, mail: {} };
  await api.db.collection('questionBank').insertOne({ ...q, paperId: exam._id });
  await api.db.collection('scheduledExams').insertOne(exam);
  const sessionId = new ObjectId();
  await api.db.collection('examSessions').insertOne({ _id: sessionId, userId: cand._id, scheduledExamId: exam._id, section: 'scheduled', status: 'submitted', scheduledScore: 2, scheduledMax: 2, scheduledPct: 100, startedAt: new Date(), endedAt: new Date() });
  await api.db.collection('examResponses').insertOne({ sessionId, questionId: q._id, answer: 'MY ANSWER 4', score: 2 });
  return { org, rec, cand, exam, q, sessionId };
}
const key = async (rec, scopes) => (await api.call('POST', '/api/integrations/keys', { name: 'ATS sync', scopes }, rec)).body;
const v1 = (path, secret) => api.call('GET', `/api/v1${path}`, undefined, secret);
const rpc = (body, auth) => api.call('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, ...body }, auth);
const tool = async (name, args, auth) => (await rpc({ method: 'tools/call', params: { name, arguments: args } }, auth)).body.result;

test('API keys are shown once, scoped, tied to one organization, and revocable', dbTest, async () => {
  const a = await setup();
  const b = await setup();
  const created = await key(a.rec, ['exams:read']);
  assert.match(created.secret, /^hx_[0-9a-f]{12}_/);
  const list = await api.call('GET', '/api/integrations', undefined, a.rec);
  assert.equal(JSON.stringify(list.body).includes(created.secret), false, 'the secret is never listed');
  assert.equal(await api.db.collection('apiKeys').countDocuments({ keyHash: created.secret }), 0, 'only a hash is stored');

  assert.equal((await v1('/exams', created.secret)).status, 200);
  assert.equal((await v1(`/exams/${a.exam._id}/candidates`, created.secret)).status, 403, 'results need their own scope');
  assert.equal((await v1(`/exams/${b.exam._id}`, created.secret)).status, 404, 'another organization\'s exam is invisible');
  assert.ok(!(await v1('/exams', created.secret)).body.exams.some((e) => e.id === String(b.exam._id)));
  assert.equal((await v1(`/exams?orgId=${b.org._id}`, created.secret)).body.exams.some((e) => e.id === String(b.exam._id)), false, 'an orgId parameter changes nothing');
  assert.equal((await v1('/exams')).status, 401);
  assert.equal((await v1('/exams', 'hx_nope')).status, 401);
  assert.equal((await v1('/exams', a.cand)).status, 403, 'candidates cannot use integrations');

  assert.equal((await api.call('DELETE', `/api/integrations/keys/${created.key.id}`, undefined, b.rec)).status, 404, 'another institution cannot revoke it');
  assert.equal((await api.call('DELETE', `/api/integrations/keys/${created.key.id}`, undefined, a.rec)).status, 200);
  assert.equal((await v1('/exams', created.secret)).status, 401);
  const trail = (await api.call('GET', '/api/admin/audit', undefined, a.rec)).body.events.map((e) => e.action);
  assert.ok(trail.includes('integration.key_create') && trail.includes('integration.key_revoke'));
});

test('the ATS API returns status summaries without answers or keys', dbTest, async () => {
  const a = await setup();
  const { secret } = await key(a.rec, ['exams:read', 'results:read']);
  const exams = (await v1('/exams', secret)).body.exams;
  assert.deepEqual(exams[0].counts, { assigned: 1, started: 1, submitted: 1 });
  const progress = (await v1(`/exams/${a.exam._id}`, secret)).body;
  assert.equal(progress.counts.submitted, 1);
  assert.deepEqual(progress.scores, { averagePct: 100, minPct: 100, maxPct: 100 });
  const roster = await v1(`/exams/${a.exam._id}/candidates`, secret);
  assert.equal(roster.body.candidates[0].status, 'submitted');
  assert.equal(roster.body.candidates[0].pct, 100);
  const status = (await v1(`/candidates/${a.cand._id}`, secret)).body;
  assert.equal(status.exams[0].status, 'submitted');
  assert.doesNotMatch(JSON.stringify([exams, progress, roster.body, status]), /SECRET|MY ANSWER|correctAnswer|embedding/);
});

test('the MCP server lists and runs read tools, scoped to the credentials', dbTest, async () => {
  const a = await setup();
  const b = await setup();
  const { secret } = await key(a.rec, ['exams:read', 'results:read']);
  const init = await rpc({ method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }, secret);
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.ok(init.body.result.capabilities.tools);
  assert.equal((await api.call('POST', '/api/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, secret)).status, 202);

  const tools = (await rpc({ method: 'tools/list' }, secret)).body.result.tools.map((t) => t.name);
  assert.deepEqual(tools, ['list_scheduled_exams', 'get_exam_progress', 'list_exam_candidates'], 'draft tools need drafts:write');
  for (const t of (await rpc({ method: 'tools/list' }, secret)).body.result.tools) assert.equal(JSON.stringify(t.inputSchema).includes('orgId'), false);

  const listed = await tool('list_scheduled_exams', {}, secret);
  assert.equal(listed.isError, false);
  assert.deepEqual(listed.structuredContent.exams.map((e) => e.id), [String(a.exam._id)]);
  const progress = await tool('get_exam_progress', { examId: String(a.exam._id) }, secret);
  assert.equal(progress.structuredContent.counts.submitted, 1);
  const roster = await tool('list_exam_candidates', { examId: String(a.exam._id) }, secret);
  assert.equal(roster.structuredContent.candidates[0].name, 'Asha Rao');
  assert.doesNotMatch(JSON.stringify(roster), /SECRET|MY ANSWER|correctAnswer/);

  assert.equal((await tool('get_exam_progress', { examId: String(b.exam._id) }, secret)).isError, true, 'cross-organization access is denied');
  assert.equal((await tool('list_scheduled_exams', { orgId: String(b.org._id) }, secret)).isError, true, 'an orgId argument is refused');
  assert.equal((await tool('preview_exam_draft', { title: 'x' }, secret)).isError, true, 'no draft scope');
  assert.equal((await rpc({ method: 'tools/call', params: { name: 'publish_exam', arguments: {} } }, secret)).body.error.code, -32602);
  assert.equal((await rpc({ method: 'nope' }, secret)).body.error.code, -32601);

  // a recruiter's own session works too, until the recruiter is removed
  assert.equal((await tool('list_scheduled_exams', {}, a.rec)).isError, false);
  await api.db.collection('users').deleteOne({ _id: a.rec._id });
  assert.equal((await rpc({ method: 'tools/list' }, a.rec)).status, 401);
});

test('drafts need a preview and an explicit confirmation, and are never published', dbTest, async () => {
  const a = await setup();
  const b = await setup();
  const { secret } = await key(a.rec, ['exams:read', 'drafts:write']);
  const other = (await key(b.rec, ['drafts:write'])).secret;
  const paper = '1. What is 2 + 2?\nA) 3\nB) 4\nC) 5\nAnswer: B\n\n2. Explain what a hash table is and when to use one. (5 marks)';
  const before = await api.db.collection('scheduledExams').countDocuments({ orgId: a.org._id });

  assert.equal((await tool('preview_exam_draft', { title: 'ab', questionsText: paper }, secret)).isError, true, 'validation errors come back');
  const preview = await tool('preview_exam_draft', { title: 'Mock drive', questionsText: paper, durationMin: 45 }, secret);
  assert.equal(preview.isError, false, preview.content[0].text);
  const { confirmationToken, preview: shown } = preview.structuredContent;
  assert.ok(shown.questionCount >= 2);
  assert.equal(await api.db.collection('scheduledExams').countDocuments({ orgId: a.org._id }), before, 'a preview saves nothing');

  assert.equal((await tool('save_exam_draft', { confirmationToken, confirm: false }, secret)).isError, true);
  assert.equal((await tool('save_exam_draft', { confirmationToken, confirm: true }, other)).isError, true, 'another organization cannot use the token');
  const saved = await tool('save_exam_draft', { confirmationToken, confirm: true }, secret);
  assert.equal(saved.isError, false, saved.content[0].text);
  const draft = await api.db.collection('scheduledExams').findOne({ _id: new ObjectId(saved.structuredContent.draftId) });
  assert.equal(draft.status, 'draft');
  assert.equal(String(draft.orgId), String(a.org._id));
  assert.equal(draft.durationMin, 45);
  assert.equal(await api.db.collection('mailOutbox').countDocuments({ examId: draft._id }), 0, 'nobody is emailed');
  assert.equal((await tool('save_exam_draft', { confirmationToken, confirm: true }, secret)).isError, true, 'a token works once');

  const copy = await tool('preview_exam_draft', { title: 'Copy of final', fromExamId: String(a.exam._id) }, secret);
  assert.equal(copy.structuredContent.preview.questionCount, 1);
  assert.equal(copy.structuredContent.preview.questions[0].hasAnswerKey, true);
  assert.equal((await tool('preview_exam_draft', { title: 'Steal', fromExamId: String(b.exam._id) }, secret)).isError, true);
});

test('webhooks are signed, deduplicated, retried, replayable and rotate without downtime', dbTest, async () => {
  const a = await setup();
  assert.match(webhookUrlProblem('http://hooks.example.test/x'), /https/);
  assert.match(webhookUrlProblem('https://10.0.0.5/x'), /private/);
  assert.equal((await api.call('POST', '/api/integrations/webhooks', { url: 'https://127.0.0.1/hook', events: ['exam.completed'] }, a.rec)).status, 400);
  const created = await api.call('POST', '/api/integrations/webhooks', { url: `${HOOKS}/a`, events: ['exam.completed', 'candidate.status_changed', 'review.completed'] }, a.rec);
  assert.equal(created.status, 201);
  const { secret } = created.body;
  const epId = created.body.webhook.id;

  // a scheduled attempt is marked: exam.completed and candidate.status_changed go out, signed
  const { finalizeScheduledSession } = await import('../lib/scheduler.js');
  const sid = new ObjectId();
  await api.db.collection('examSessions').insertOne({ _id: sid, userId: a.cand._id, scheduledExamId: a.exam._id, section: 'scheduled', status: 'in_progress', questionIds: [a.q._id], deadlineAt: new Date(Date.now() + 30 * MIN) });
  received.length = 0;
  await finalizeScheduledSession(api.db, { _id: sid }, 'submitted');
  await new Promise((r) => setTimeout(r, 300));
  const completed = received.find((r) => r.headers['hirex-event'] === 'exam.completed');
  assert.ok(completed, 'delivered');
  assert.equal(verifySignature(completed.headers['hirex-signature'], completed.body, secret), true);
  assert.equal(verifySignature(completed.headers['hirex-signature'], completed.body, 'whsec_wrong'), false);
  assert.equal(verifySignature(completed.headers['hirex-signature'], `${completed.body} `, secret), false, 'a changed body fails');
  const body = JSON.parse(completed.body);
  assert.equal(body.id, `exam.completed:${sid}`);
  assert.equal(completed.headers['hirex-event-id'], body.id);
  assert.equal(body.data.candidateId, String(a.cand._id));
  assert.doesNotMatch(completed.body, /SECRET|MY ANSWER|correctAnswer|embedding/);

  // the same event again creates no second delivery
  const { emitEvent } = await import('../lib/webhooks.js');
  assert.equal(await emitEvent(api.db, a.org._id, 'exam.completed', body.data, body.id), 0);

  // a failing receiver is retried later with backoff, then can be replayed by hand
  receiverStatus = 500;
  const ev = `exam.completed:${new ObjectId()}`;
  await emitEvent(api.db, a.org._id, 'exam.completed', { examId: String(a.exam._id) }, ev);
  await new Promise((r) => setTimeout(r, 300));
  let d = await api.db.collection('webhookDeliveries').findOne({ eventId: ev });
  assert.equal(d.status, 'retrying');
  assert.equal(d.attempts, 1);
  assert.ok(d.nextAttemptAt > new Date());
  receiverStatus = 200;
  assert.equal(await drainWebhooks(api.db, { now: new Date(Date.now() + 60 * MIN) }), 1);
  d = await api.db.collection('webhookDeliveries').findOne({ eventId: ev });
  assert.equal(d.status, 'delivered');
  const replay = await api.call('POST', `/api/integrations/webhooks/${epId}/deliveries/${d._id}/replay`, {}, a.rec);
  assert.equal(replay.body.status, 'delivered');
  const log = (await api.call('GET', `/api/integrations/webhooks/${epId}/deliveries`, undefined, a.rec)).body.deliveries;
  assert.ok(log.length >= 3 && log.every((x) => x.eventId));

  // rotation: both signatures for a day, so the receiver can switch secrets
  const rotated = await api.call('POST', `/api/integrations/webhooks/${epId}/rotate`, {}, a.rec);
  received.length = 0;
  await api.call('POST', `/api/integrations/webhooks/${epId}/test`, {}, a.rec);
  const ping = received[0];
  assert.equal(verifySignature(ping.headers['hirex-signature'], ping.body, rotated.body.secret), true);
  assert.equal(verifySignature(ping.headers['hirex-signature'], ping.body, secret), true, 'the old secret still verifies during the grace period');
  const other = await setup();
  assert.equal((await api.call('POST', `/api/integrations/webhooks/${epId}/rotate`, {}, other.rec)).status, 404);
  assert.equal((await api.call('DELETE', `/api/integrations/webhooks/${epId}`, undefined, a.rec)).status, 200);
});

test('starting an exam and resolving a review emit their events', dbTest, async () => {
  const a = await setup();
  await api.call('POST', '/api/integrations/webhooks', { url: `${HOOKS}/b`, events: ['candidate.status_changed', 'review.completed'] }, a.rec);
  const starter = await api.candidate({ orgId: a.org._id });
  received.length = 0;
  process.env.FACE_GATE_SCHEDULED = 'off';
  const started = await api.call('POST', `/api/scheduled/${a.exam._id}/start`, {}, starter);
  assert.equal(started.status, 201);
  await new Promise((r) => setTimeout(r, 300));
  const ev = received.map((r) => JSON.parse(r.body)).find((b) => b.type === 'candidate.status_changed');
  assert.equal(ev.data.status, 'started');
  assert.equal(ev.data.candidateId, String(starter._id));

  await api.db.collection('examSessions').updateOne({ _id: a.sessionId }, { $set: { deadlineAt: new Date(Date.now() - 10 * MIN) } });
  const reqId = new ObjectId();
  await api.db.collection('reviewRequests').insertOne({ _id: reqId, sessionId: a.sessionId, userId: a.cand._id, orgId: a.org._id, questionId: null, message: 'please look again', status: 'open', createdAt: new Date() });
  received.length = 0;
  assert.equal((await api.call('POST', `/api/admin/reviews/${reqId}/resolve`, { decision: 'upheld', note: 'Marked correctly.' }, a.rec)).status, 200);
  await new Promise((r) => setTimeout(r, 300));
  const review = received.map((r) => JSON.parse(r.body)).find((b) => b.type === 'review.completed');
  assert.equal(review.data.decision, 'upheld');
  assert.equal(review.id, `review.completed:${reqId}`);
});
