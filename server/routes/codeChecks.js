// Code similarity checks for recruiters: per coding question, every pair of the institution's students whose
// final submissions share most of their structure. Confirming a match adds an integrity flag to both attempts
// (which the candidate can explain); clearing it dismisses those flags. Nothing is flagged automatically.
import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { oid, recruiterScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { cleanNote } from '../lib/flags.js';
import { fixEscapes } from '../lib/runner.js';
import { filterStudents } from '../lib/placement.js';
import { compareBatch, HIGH, MEDIUM, pairEvidence, REPORT_FROM } from '../lib/codeSimilarity.js';
import { buildTimeline, summarize } from '../lib/codeReplay.js';
import { loadStudents } from './placement.js';

export const codeCheckRoutes = express.Router();
codeCheckRoutes.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

const MAX_BATCH = 600;
const orgOf = (req) => (req.orgId ? oid(req.orgId) : null);
const title = (q) => String(q?.prompt ?? 'Coding question').split('\n')[0].slice(0, 140);
const pairKey = (a, b) => [String(a), String(b)].sort().join(':');

async function scopedStudents(db, req) {
  return filterStudents(await loadStudents(db, req), req.query).filter((s) => s.id);
}

/** Each student's latest submission for this question. */
async function latestSubmissions(db, questionId, userIds) {
  return db.collection('codeSubmissions').aggregate([
    { $match: { questionId, userId: { $in: userIds } } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$userId', doc: { $first: '$$ROOT' } } },
    { $replaceRoot: { newRoot: '$doc' } },
    { $limit: MAX_BATCH },
  ]).toArray();
}

async function questionFor(db, id) {
  const q = await db.collection('questionBank').findOne({ _id: id, qtype: 'coding' }, { projection: { prompt: 1, category: 1, round: 1, starterCode: 1 } });
  if (!q) return null;
  return { ...q, starter: q.starterCode ? Object.fromEntries(Object.entries(q.starterCode).map(([k, v]) => [k, fixEscapes(v)])) : {} };
}

codeCheckRoutes.get('/questions', asyncHandler(async (req, res) => {
  const db = await getDb();
  const students = await scopedStudents(db, req);
  const ids = students.map((s) => oid(s.id));
  const rows = ids.length ? await db.collection('codeSubmissions').aggregate([
    { $match: { userId: { $in: ids } } },
    { $group: { _id: '$questionId', users: { $addToSet: '$userId' }, last: { $max: '$createdAt' } } },
    { $project: { students: { $size: '$users' }, last: 1 } },
    { $sort: { students: -1 } },
    { $limit: 300 },
  ]).toArray() : [];
  const qs = new Map((await db.collection('questionBank').find({ _id: { $in: rows.map((r) => r._id) } }).project({ prompt: 1, category: 1, round: 1 }).toArray()).map((q) => [String(q._id), q]));
  const reviews = await db.collection('codeSimilarityReviews').aggregate([
    { $match: { orgId: orgOf(req), questionId: { $in: rows.map((r) => r._id) } } },
    { $group: { _id: { q: '$questionId', d: '$decision' }, n: { $sum: 1 } } },
  ]).toArray();
  const byQ = new Map();
  for (const r of reviews) { const k = String(r._id.q); byQ.set(k, { ...(byQ.get(k) ?? {}), [r._id.d]: r.n }); }
  res.json({
    questions: rows.filter((r) => qs.has(String(r._id))).map((r) => {
      const q = qs.get(String(r._id));
      return { id: String(r._id), title: title(q), topic: q.category ?? '', round: q.round, students: r.students, lastSubmittedAt: r.last, reviewed: byQ.get(String(r._id)) ?? {} };
    }),
    thresholds: { report: REPORT_FROM, medium: MEDIUM, high: HIGH },
  });
}));

codeCheckRoutes.get('/questions/:id', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  if (!qid) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const q = await questionFor(db, qid);
  if (!q) return res.status(404).json({ error: 'not_found' });
  const students = await scopedStudents(db, req);
  const byId = new Map(students.map((s) => [s.id, s]));
  const subs = await latestSubmissions(db, qid, students.map((s) => oid(s.id)));
  const batch = subs.map((s) => ({ id: String(s._id), userId: String(s.userId), language: s.language, code: s.code ?? '' }));
  const result = compareBatch(batch, { starter: q.starter });
  const subById = new Map(subs.map((s) => [String(s._id), s]));
  const reviews = new Map((await db.collection('codeSimilarityReviews').find({ orgId: orgOf(req), questionId: qid }).toArray()).map((r) => [r.pairKey, r]));
  const side = (id) => {
    const s = subById.get(id);
    const st = byId.get(String(s.userId));
    return { submissionId: id, sessionId: String(s.sessionId), userId: String(s.userId), name: st?.name ?? '', email: st?.email ?? '', branch: st?.branch ?? '', language: s.language, passed: s.passed ?? null, total: s.total ?? null, submittedAt: s.createdAt };
  };
  res.json({
    question: { id: String(qid), title: title(q), topic: q.category ?? '', round: q.round },
    compared: result.compared,
    tooShort: result.tooShort,
    languages: [...new Set(batch.map((b) => b.language))],
    pairs: result.pairs.slice(0, 200).map((p) => {
      const r = reviews.get(pairKey(p.a, p.b));
      return { ...p, a: side(p.a), b: side(p.b), review: r ? { decision: r.decision, note: r.note, at: r.at } : null };
    }),
    thresholds: { report: REPORT_FROM, medium: MEDIUM, high: HIGH },
  });
}));

/** Loads both submissions of a pair, checking they answer this question and belong to students in scope. */
async function loadPair(db, req, qid, aId, bId) {
  const ids = [oid(aId), oid(bId)];
  if (!ids[0] || !ids[1] || String(ids[0]) === String(ids[1])) return null;
  const subs = await db.collection('codeSubmissions').find({ _id: { $in: ids }, questionId: qid }).toArray();
  if (subs.length !== 2) return null;
  const users = await db.collection('users').find({ _id: { $in: subs.map((s) => s.userId) }, role: 'candidate', ...(req.orgId ? { orgId: oid(req.orgId) } : { demo: { $ne: true } }) })
    .project({ displayName: 1, email: 1, department: 1 }).toArray();
  if (users.length !== 2) return null;
  const byUser = new Map(users.map((u) => [String(u._id), u]));
  const [a, b] = ids.map((id) => subs.find((s) => String(s._id) === String(id)));
  return { a, b, ua: byUser.get(String(a.userId)), ub: byUser.get(String(b.userId)) };
}

codeCheckRoutes.get('/questions/:id/pair', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const db = await getDb();
  const q = qid && await questionFor(db, qid);
  if (!q) return res.status(404).json({ error: 'not_found' });
  const pair = await loadPair(db, req, qid, req.query.a, req.query.b);
  if (!pair) return res.status(404).json({ error: 'not_found' });
  const students = await scopedStudents(db, { ...req, query: {} });
  const batch = (await latestSubmissions(db, qid, students.map((s) => oid(s.id)))).map((s) => ({ language: s.language, code: s.code ?? '' }));
  const ev = pairEvidence({ language: pair.a.language, code: pair.a.code ?? '' }, { language: pair.b.language, code: pair.b.code ?? '' }, { starter: q.starter, batch });
  const review = await db.collection('codeSimilarityReviews').findOne({ orgId: orgOf(req), questionId: qid, pairKey: pairKey(pair.a._id, pair.b._id) });
  const view = (s, u, lines) => ({ submissionId: String(s._id), sessionId: String(s.sessionId), name: u.displayName ?? '', email: u.email, branch: u.department ?? '', language: s.language, code: s.code ?? '', passed: s.passed ?? null, total: s.total ?? null, submittedAt: s.createdAt, matchedLines: lines });
  res.json({
    question: { id: String(qid), title: title(q) },
    score: ev.score, aPct: ev.aPct, bPct: ev.bPct,
    a: view(pair.a, pair.ua, ev.aLines),
    b: view(pair.b, pair.ub, ev.bLines),
    review: review ? { decision: review.decision, note: review.note, at: review.at } : null,
  });
}));

codeCheckRoutes.post('/questions/:id/pair/decision', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const db = await getDb();
  const q = qid && await questionFor(db, qid);
  if (!q) return res.status(404).json({ error: 'not_found' });
  const decision = req.body?.decision;
  if (!['confirmed', 'cleared'].includes(decision)) return res.status(400).json({ error: 'invalid_input', detail: 'decision must be "confirmed" or "cleared".' });
  const note = cleanNote(req.body?.note, { required: decision === 'cleared' });
  if (note === null) return res.status(400).json({ error: 'invalid_input', detail: 'Say why the match is cleared (up to 1000 characters).' });
  const pair = await loadPair(db, req, qid, req.body?.a, req.body?.b);
  if (!pair) return res.status(404).json({ error: 'not_found' });
  const key = pairKey(pair.a._id, pair.b._id);
  const score = Math.round(Number(req.body?.score) || 0);
  const now = new Date();
  await db.collection('codeSimilarityReviews').updateOne(
    { orgId: orgOf(req), questionId: qid, pairKey: key },
    { $set: { decision, note, score, by: req.userId, at: now, submissions: [pair.a._id, pair.b._id] } },
    { upsert: true },
  );
  const flags = db.collection('violations');
  if (decision === 'confirmed') {
    for (const s of [pair.a, pair.b]) {
      const message = `Code for "${title(q)}" closely matches another candidate's submission${score ? ` (${score}% shared structure)` : ''}. A recruiter reviewed the match.`;
      await flags.updateOne(
        { sessionId: s.sessionId, type: 'CODE_SIMILARITY', similarityPair: key },
        { $setOnInsert: { sessionId: s.sessionId, userId: s.userId, type: 'CODE_SIMILARITY', severity: 'high', message, similarityPair: key, createdAt: now }, $unset: { review: '' } },
        { upsert: true },
      );
    }
  } else {
    await flags.updateMany({ type: 'CODE_SIMILARITY', similarityPair: key }, { $set: { review: { status: 'dismissed', note: `Cleared after code review: ${note}`, by: req.userId, at: now } } });
  }
  await recordAudit(db, req, {
    action: `code.similarity_${decision}`,
    target: { type: 'code_pair', id: key, label: `${title(q)} · ${pair.ua.email} / ${pair.ub.email}` },
    after: { score },
    note: note || undefined,
  });
  res.json({ review: { decision, note, at: now } });
}));

/* ----------------------------------------------------------------- code replay */

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** Every student's latest submission for a question, with totals from its edit recording. */
codeCheckRoutes.get('/questions/:id/submissions', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  if (!qid) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const q = await questionFor(db, qid);
  if (!q) return res.status(404).json({ error: 'not_found' });
  const students = await scopedStudents(db, req);
  const byId = new Map(students.map((s) => [s.id, s]));
  const subs = await latestSubmissions(db, qid, students.map((s) => oid(s.id)));
  const totals = subs.length ? await db.collection('codeReplays').aggregate([
    { $match: { questionId: qid, sessionId: { $in: subs.map((s) => s.sessionId) } } },
    { $group: {
      _id: { s: '$sessionId', l: '$language' }, chunks: { $sum: 1 },
      typed: { $sum: '$stats.typed' }, pasted: { $sum: '$stats.pasted' }, pastes: { $sum: '$stats.bigPastes' },
      largestPaste: { $max: '$stats.largestPaste' }, activeMs: { $sum: '$stats.activeMs' },
    } },
  ]).toArray() : [];
  const byKey = new Map(totals.map((t) => [`${t._id.s}:${t._id.l}`, t]));
  const rows = subs.map((s) => {
    const st = byId.get(String(s.userId));
    const t = byKey.get(`${s.sessionId}:${s.language}`);
    return {
      submissionId: String(s._id), sessionId: String(s.sessionId), userId: String(s.userId), name: st?.name ?? '', email: st?.email ?? '', branch: st?.branch ?? '',
      language: s.language, passed: s.passed ?? null, total: s.total ?? null, submittedAt: s.createdAt,
      recording: t ? { activeMs: t.activeMs, typed: t.typed, pasted: t.pasted, pastedPct: pct(t.pasted, t.typed + t.pasted), pastes: t.pastes, largestPaste: t.largestPaste } : null,
    };
  });
  rows.sort((a, b) => (b.recording?.pastedPct ?? -1) - (a.recording?.pastedPct ?? -1) || a.name.localeCompare(b.name));
  res.json({ question: { id: String(qid), title: title(q), topic: q.category ?? '', round: q.round }, submissions: rows });
}));

/** The edit timeline behind one submission, up to the moment it was submitted. */
codeCheckRoutes.get('/questions/:id/replay', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const sid = oid(req.query.submission);
  if (!qid || !sid) return res.status(404).json({ error: 'not_found' });
  const db = await getDb();
  const q = await questionFor(db, qid);
  if (!q) return res.status(404).json({ error: 'not_found' });
  const sub = await db.collection('codeSubmissions').findOne({ _id: sid, questionId: qid });
  if (!sub) return res.status(404).json({ error: 'not_found' });
  const user = await db.collection('users').findOne({ _id: sub.userId, role: 'candidate', ...(req.orgId ? { orgId: oid(req.orgId) } : { demo: { $ne: true } }) }, { projection: { displayName: 1, email: 1, department: 1 } });
  if (!user) return res.status(404).json({ error: 'not_found' });
  const chunks = await db.collection('codeReplays').find({ sessionId: sub.sessionId, questionId: qid, language: sub.language }).project({ start: 1, seq: 1, events: 1 }).toArray();
  const { events } = buildTimeline(chunks, { until: sub.createdAt });
  res.json({
    question: { id: String(qid), title: title(q) },
    student: { name: user.displayName ?? '', email: user.email, branch: user.department ?? '' },
    submission: { submissionId: String(sub._id), language: sub.language, code: sub.code ?? '', passed: sub.passed ?? null, total: sub.total ?? null, submittedAt: sub.createdAt },
    recorded: events.length > 0,
    summary: summarize(events, sub.code ?? ''),
    events: events.map((e) => [e.at, e.from, e.to, e.text, e.kind]),
  });
}));
