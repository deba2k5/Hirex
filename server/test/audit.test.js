import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { auditScope, safeSummary } from '../lib/audit.js';
import { canRequestReview, effectiveScore, overrideProblem } from '../lib/review.js';

test('audit summaries drop secrets, answers, keys and biometric data at any depth', () => {
  const s = safeSummary({
    title: 'Final', password: 'x', passwordHash: 'h', token: 't', correctAnswer: '4', answer: 'B', questions: [{ prompt: 'p' }],
    embedding: [1, 2], joinCode: 'ABC', nested: { apiKey: 'k', snapshotBase64: 'AAA', status: 'ok', reason: 'regraded' },
    score: 3, startAt: new Date('2026-12-28T10:00:00Z'), id: new ObjectId('000000000000000000000002'),
  });
  assert.deepEqual(s, { title: 'Final', nested: { status: 'ok', reason: 'regraded' }, score: 3, startAt: '2026-12-28T10:00:00.000Z', id: '000000000000000000000002' });
  assert.deepEqual(safeSummary({ recordings: 3, snapshotsDays: null, snapshots: ['AAAA'] }), { recordings: 3, snapshotsDays: null }, 'count keys keep numbers only');
  assert.equal(safeSummary('x'.repeat(500)).length, 201);
  assert.equal(safeSummary(Array.from({ length: 80 }, (_, i) => i)).length, 51);
});

test('an institution recruiter\'s audit filter is pinned to their own organization', () => {
  const org = new ObjectId();
  const other = new ObjectId();
  assert.deepEqual(auditScope({ orgId: String(org) }, { orgId: String(other) }), { orgId: org });
  assert.deepEqual(auditScope({}, { orgId: String(other) }), { orgId: other }, 'the platform admin may narrow to one');
  const f = auditScope({ orgId: String(org) }, { action: 'exam.publish,exam.cancel', from: '2026-01-01', to: 'nonsense' });
  assert.deepEqual(f.action, { $in: ['exam.publish', 'exam.cancel'] });
  assert.ok(f.at.$gte instanceof Date && !f.at.$lte);
});

test('a reviewer override counts instead of the AI mark, and must be valid', () => {
  assert.equal(effectiveScore({ score: 2 }), 2);
  assert.equal(effectiveScore({ score: 2, review: { score: 4.5 } }), 4.5);
  assert.equal(effectiveScore({ score: 2, review: { score: 0 } }), 0);
  const q = { points: 5 };
  assert.match(overrideProblem({ score: 6, reason: 'too generous' }, q), /between 0 and 5/);
  assert.match(overrideProblem({ score: 2.3, reason: 'odd marks' }, q), /half marks/);
  assert.match(overrideProblem({ score: 3, reason: 'no' }, q), /reason/);
  assert.equal(overrideProblem({ score: 3.5, reason: 'Covers two key points' }, q), null);
});

test('reviews open only once a result is final and visible', () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  assert.equal(canRequestReview({ status: 'in_progress' }, now), false);
  assert.equal(canRequestReview({ status: 'submitted', section: 'aptitude' }, now), true);
  assert.equal(canRequestReview({ status: 'submitted', section: 'scheduled', deadlineAt: new Date(now + 60_000) }, now), false);
  assert.equal(canRequestReview({ status: 'auto_submitted', section: 'scheduled', deadlineAt: new Date(now - 5 * 60_000) }, now), true);
});
