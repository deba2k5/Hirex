// Code replay: the pure timeline functions (no database) and the candidate and recruiter routes (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { buildTimeline, chunkStats, cleanEvents, MAX_EVENTS, summarize } from '../lib/codeReplay.js';

const PASTE = 'for i in range(n):\n    total += a[i]\n';

test('malformed chunks are refused', () => {
  assert.equal(cleanEvents([]), null);
  assert.equal(cleanEvents([[0, 0, 0, 'a']]), null, 'four fields');
  assert.equal(cleanEvents([[0, 2, 1, 'a', 'i']]), null, 'to before from');
  assert.equal(cleanEvents([[0, 0, 0, 'a', 'z']]), null, 'unknown kind');
  assert.equal(cleanEvents([[5, 0, 0, 'a', 'i'], [4, 0, 0, 'b', 'i']]), null, 'out of order');
  assert.equal(cleanEvents([[0, 0, 0, 'x'.repeat(200_001), 'p']]), null, 'too much text');
  assert.equal(cleanEvents(Array.from({ length: MAX_EVENTS + 1 }, (_, i) => [i, 0, 0, 'a', 'i'])), null);
  assert.ok(cleanEvents([[0, 0, 0, 'a', 'i']]));
});

test('chunk totals separate typing from pasting and leave out idle time', () => {
  const s = chunkStats([[0, 0, 0, 'def f():\n', 's'], [1000, 9, 9, 'x', 'i'], [1200, 10, 10, PASTE, 'p'], [90_000, 0, 3, '', 'd'], [90_500, 0, 0, 'ab', 'i']]);
  assert.deepEqual({ typed: s.typed, pasted: s.pasted, deleted: s.deleted, pastes: s.pastes, bigPastes: s.bigPastes }, { typed: 3, pasted: PASTE.length, deleted: 3, pastes: 1, bigPastes: 0 });
  assert.equal(s.activeMs, 1000 + 200 + 500, 'the 88-second gap is not counted');
});

test('a timeline merges chunks, survives a page reload and stops at the submission', () => {
  const t0 = new Date('2026-12-01T10:00:00Z');
  const reload = new Date(+t0 + 60_000);
  const chunks = [
    { start: reload, seq: 0, events: [[0, 0, 0, 'abc', 's'], [500, 3, 3, PASTE, 'p']] },  // new recorder after a reload
    { start: t0, seq: 1, events: [[2000, 2, 2, 'c', 'i']] },
    { start: t0, seq: 0, events: [[0, 0, 0, '', 's'], [1000, 0, 0, 'ab', 'i']] },
  ];
  const { events, final } = buildTimeline(chunks);
  assert.equal(final, `abc${PASTE}`);
  assert.deepEqual(events.map((e) => e.at), [0, 1000, 2000, 60_000, 60_500]);
  const early = buildTimeline(chunks, { until: new Date(+t0 + 2000) });
  assert.equal(early.final, 'abc', 'edits after the submission (beyond a short grace) are not shown');

  const s = summarize(events, `abc${PASTE}`);
  assert.equal(s.pastes.length, 0, `a ${PASTE.length}-character paste is below the large-paste size`);
  assert.equal(s.typed, 3);
  assert.equal(s.matchesSubmission, true);
  assert.equal(summarize(events, 'something else').matchesSubmission, false);
  const big = summarize([{ at: 0, from: 0, to: 0, text: 'x = 1\n', kind: 'i' }, { at: 10, from: 6, to: 6, text: PASTE.repeat(3), kind: 'p' }], null);
  assert.deepEqual(big.pastes, [{ index: 1, at: 10, chars: PASTE.length * 3, lines: 7, line: 2 }]);
  assert.equal(big.pastedPct, Math.round((PASTE.length * 3) / (PASTE.length * 3 + 6) * 100));
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

async function setup() {
  const company = await api.generalCompany();
  const org = await api.org();
  const rec = await api.recruiter(org);
  const qid = new ObjectId();
  await api.db.collection('questionBank').insertOne({ _id: qid, companyId: company._id, round: 'coding1', qtype: 'coding', category: 'Arrays', prompt: 'Sum of an array\nRead n numbers…', points: 10 });
  const cand = await api.candidate({ orgId: org._id, department: 'CSE' });
  const sessionId = new ObjectId();
  await api.db.collection('examSessions').insertOne({ _id: sessionId, userId: cand._id, companyId: company._id, section: 'coding1', status: 'in_progress', startedAt: new Date(), createdAt: new Date() });
  return { org, rec, qid, cand, sessionId };
}

const post = (body, user) => api.call('POST', '/api/code/replay', body, user);

test('the editor stores edit chunks only for its own open attempt, once per chunk', dbTest, async () => {
  const { qid, cand, sessionId } = await setup();
  const start = Date.now() - 5000;
  const chunk = { sessionId: String(sessionId), questionId: String(qid), language: 'Python', start, seq: 0, events: [[0, 0, 0, '', 's'], [100, 0, 0, 'n = int(input())\n', 'i']] };
  assert.equal((await post(chunk, cand)).status, 200);
  assert.equal((await post(chunk, cand)).status, 200, 'a retried chunk is accepted');
  assert.equal(await api.db.collection('codeReplays').countDocuments({ sessionId }), 1, 'and stored once');

  assert.equal((await post({ ...chunk, seq: 1, events: [[0, 0, 0, 'a']] }, cand)).status, 400);
  assert.equal((await post({ ...chunk, seq: 1, language: 'Brainfuck' }, cand)).status, 400);
  assert.equal((await post({ ...chunk, seq: 1, start: Date.now() - 30 * 86400e3 }, cand)).status, 400);
  assert.equal((await post({ ...chunk, seq: 1, questionId: String(new ObjectId()) }, cand)).status, 404);
  const other = await api.candidate();
  assert.equal((await post({ ...chunk, seq: 1 }, other)).status, 404, "someone else's attempt");

  await api.db.collection('examSessions').updateOne({ _id: sessionId }, { $set: { status: 'submitted', endedAt: new Date() } });
  assert.equal((await post({ ...chunk, seq: 1 }, cand)).status, 409, 'nothing after the attempt closes');
});

test('recruiters see typing and paste totals and can replay a submission; other institutions cannot', dbTest, async () => {
  const { rec, qid, cand, sessionId } = await setup();
  const start = Date.now() - 120_000;
  const typed = 'n = int(input())\na = list(map(int, input().split()))\ntotal = 0\n';
  const pasted = `${PASTE}print(total)\n`;
  const base = { sessionId: String(sessionId), questionId: String(qid), language: 'Python', start };
  assert.equal((await post({ ...base, seq: 0, events: [[0, 0, 0, '', 's'], [1000, 0, 0, typed, 'i']] }, cand)).status, 200);
  assert.equal((await post({ ...base, seq: 1, events: [[3000, typed.length, typed.length, pasted, 'p']] }, cand)).status, 200);
  const code = typed + pasted;
  const { insertedId } = await api.db.collection('codeSubmissions').insertOne({ sessionId, userId: cand._id, questionId: qid, language: 'Python', code, passed: 4, total: 4, createdAt: new Date() });

  const list = await api.call('GET', `/api/admin/code-checks/questions/${qid}/submissions`, undefined, rec);
  assert.equal(list.status, 200);
  assert.equal(list.body.submissions.length, 1);
  const row = list.body.submissions[0];
  assert.equal(row.submissionId, String(insertedId));
  assert.deepEqual({ typed: row.recording.typed, pasted: row.recording.pasted, pastes: row.recording.pastes, activeMs: row.recording.activeMs }, { typed: typed.length, pasted: pasted.length, pastes: 1, activeMs: 1000 });
  assert.equal(row.recording.pastedPct, Math.round((pasted.length / code.length) * 100));

  const replay = await api.call('GET', `/api/admin/code-checks/questions/${qid}/replay?submission=${insertedId}`, undefined, rec);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.recorded, true);
  assert.equal(replay.body.events.length, 3);
  assert.equal(replay.body.summary.matchesSubmission, true);
  assert.equal(replay.body.summary.pastes.length, 1);
  assert.equal(replay.body.summary.pastes[0].line, 4);

  const otherRec = await api.recruiter(await api.org());
  assert.equal((await api.call('GET', `/api/admin/code-checks/questions/${qid}/replay?submission=${insertedId}`, undefined, otherRec)).status, 404);
  assert.equal((await api.call('GET', `/api/admin/code-checks/questions/${qid}/submissions`, undefined, otherRec)).body.submissions.length, 0);
  assert.equal((await api.call('GET', `/api/admin/code-checks/questions/${qid}/replay?submission=${insertedId}`, undefined, cand)).status, 403);

  const exported = await api.call('GET', '/api/privacy/export', undefined, cand);
  assert.equal(exported.status, 200);
  assert.equal(exported.body.codeEditHistory.length, 2, 'candidates get their edit history in their data export');
});

test('a submission without a recording says so', dbTest, async () => {
  const { rec, qid, cand, sessionId } = await setup();
  const { insertedId } = await api.db.collection('codeSubmissions').insertOne({ sessionId, userId: cand._id, questionId: qid, language: 'Python', code: 'print(1)', passed: 0, total: 3, createdAt: new Date() });
  const replay = await api.call('GET', `/api/admin/code-checks/questions/${qid}/replay?submission=${insertedId}`, undefined, rec);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.recorded, false);
  const list = await api.call('GET', `/api/admin/code-checks/questions/${qid}/submissions`, undefined, rec);
  assert.equal(list.body.submissions[0].recording, null);
});
