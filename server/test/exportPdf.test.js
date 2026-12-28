// "Download my data" as a PDF: the builder on its own, and the route (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { exportPdf } from '../lib/exportPdf.js';

const pages = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

test('an account with nothing in it still gives a valid one-page PDF', async () => {
  const pdf = await exportPdf({ exportedAt: new Date(), account: { email: 'a@example.test', role: 'candidate' }, consent: [], face: { stored: false }, sessions: [], answers: [], codeSubmissions: [], codeEditHistory: [], assistantChats: [], cvs: [], proctoringFlags: [], assistiveTechnologyEvents: [], voiceAnswers: [], faceChecks: [], reviewRequests: [], payments: [], files: { recordings: [], snapshots: [] } });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.subarray(-8).toString(), /%%EOF/);
  assert.ok(pages(pdf) >= 1 && pages(pdf) <= 2, `${pages(pdf)} pages`);
});

test('long code, many answers and non-Latin text lay out over several pages without failing', async () => {
  const sid = new ObjectId();
  const qid = new ObjectId();
  const longCode = Array.from({ length: 450 }, (_, i) => `    line_${i} = compute(${i})  # step ${i}`).join('\n');
  const pdf = await exportPdf({
    exportedAt: new Date(),
    account: { email: 'b@example.test', displayName: 'अनन्या Rao 😊', role: 'candidate', department: 'CSE', createdAt: new Date() },
    consent: [{ notice: 'camera', version: '2', choice: 'accepted', at: new Date() }],
    face: { stored: true, createdAt: new Date() },
    sessions: [{ _id: sid, section: 'coding1', status: 'submitted', startedAt: new Date(), endedAt: new Date(), coding1Pct: 72 }],
    answers: Array.from({ length: 60 }, (_, i) => ({ sessionId: sid, questionId: qid, answer: `Answer ${i} — “quoted” ₹500`, score: 1 })),
    codeSubmissions: [{ sessionId: sid, questionId: qid, language: 'Python', code: longCode, passed: 3, total: 5, createdAt: new Date() }],
    codeEditHistory: [{ sessionId: sid, events: [[0, 0, 0, 'x', 'i']] }],
    assistantChats: [{ sessionId: sid, messages: [{ role: 'user', content: 'hint?' }, { role: 'assistant', content: 'Try two pointers.' }] }],
    cvs: [], proctoringFlags: [{ sessionId: sid, type: 'TAB_SWITCH', severity: 'medium', message: 'Left the exam tab', createdAt: new Date(), review: { status: 'dismissed' } }],
    assistiveTechnologyEvents: [], voiceAnswers: [], faceChecks: [{ ok: true }], reviewRequests: [],
    payments: [{ planName: 'Student', amount: 49900, currency: 'INR', status: 'paid', paidAt: new Date() }],
    files: { recordings: [{ bytes: 3_000_000 }], snapshots: [] },
  }, { questions: new Map([[String(qid), { prompt: 'Sum of pairs\nlong text', round: 'coding1' }]]) });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pages(pdf) >= 4, `expected several pages, got ${pages(pdf)}`);
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

test('candidates download their own data as a PDF; it needs a candidate sign-in', dbTest, async () => {
  const cand = await api.candidate({ department: 'ECE' });
  await api.db.collection('examSessions').insertOne({ _id: new ObjectId(), userId: cand._id, section: 'aptitude', status: 'submitted', startedAt: new Date(), endedAt: new Date(), aptitudePct: 64 });
  const res = await api.call('GET', '/api/privacy/export.pdf', undefined, cand);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /attachment; filename="hirex-my-data-\d{4}-\d{2}-\d{2}\.pdf"/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(String(res.body).startsWith('%PDF-'));
  assert.equal((await api.call('GET', '/api/privacy/export.pdf')).status, 401);
  assert.equal((await api.call('GET', '/api/privacy/export.pdf', undefined, api.platformAdmin)).status, 403);
  // the JSON export still works alongside it
  assert.equal((await api.call('GET', '/api/privacy/export', undefined, cand)).body.account.email, cand.email);
});
