import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { interviewOpen, questionInSession, sessionOpen } from '../lib/sessionAccess.js';

const company = new ObjectId();
const mine = new ObjectId();
const other = new ObjectId();
const session = (extra = {}) => ({ _id: new ObjectId(), companyId: company, status: 'in_progress', ...extra });

test('judging needs an in-progress practice session', () => {
  assert.equal(sessionOpen(session()), true);
  for (const status of ['submitted', 'auto_submitted', 'abandoned', 'face_gate_pending', 'pending_manual_review', 'something_new']) {
    assert.equal(sessionOpen(session({ status })), false, status);
  }
});

test('a scheduled exam stays open until it is submitted, finalizing or past the bell', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  const scheduled = (extra) => session({ section: 'scheduled', status: 'in_progress', ...extra });
  assert.equal(sessionOpen(scheduled({ deadlineAt: new Date(now + 60_000) }), now), true);
  assert.equal(sessionOpen(scheduled({ deadlineAt: new Date(now - 30_000) }), now), true, 'final autosave grace');
  assert.equal(sessionOpen(scheduled({ deadlineAt: new Date(now - 5 * 60_000) }), now), false);
  assert.equal(sessionOpen(scheduled({ finalizing: true }), now), false);
  assert.equal(sessionOpen(scheduled({ status: 'submitted' }), now), false);
  assert.equal(sessionOpen(scheduled({ status: 'abandoned' }), now), false);
});

test('only questions on the session paper can be judged', () => {
  const s = session({ questionIds: [mine], questionRound: 'coding1' });
  assert.equal(questionInSession(s, { _id: mine, round: 'coding1', companyId: company }), true);
  assert.equal(questionInSession(s, { _id: other, round: 'coding1', companyId: company }), false);
  assert.equal(questionInSession(s, null), false);
});

test('older sessions without a paper reach only their company shared coding pool', () => {
  const s = session();
  assert.equal(questionInSession(s, { _id: mine, round: 'coding1', companyId: company }), true);
  assert.equal(questionInSession(s, { _id: mine, round: 'coding1', companyId: new ObjectId() }), false);
  assert.equal(questionInSession(s, { _id: mine, round: 'coding1', companyId: company, sessionId: new ObjectId() }), false);
  assert.equal(questionInSession(s, { _id: mine, round: 'aptitude', companyId: company }), false);
});

test('the live interview is locked once its session ends', () => {
  assert.equal(interviewOpen(session()), true);
  for (const status of ['submitted', 'auto_submitted', 'abandoned', 'face_gate_pending']) {
    assert.equal(interviewOpen(session({ status })), false, status);
  }
  assert.equal(interviewOpen(null), false);
});
