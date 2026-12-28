// Human review of AI-marked answers.
//   /api/reviews        (candidate) ask for a review of a finished result, and follow its status
//   /api/admin/reviews  (recruiter) the review queue, one session's AI-marked answers, overrides and decisions
// A candidate's request never changes a score: only a recruiter of the candidate's organization can.
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { recruiterScope, studentScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { promptText } from '../lib/prompts.js';
import {
  MAX_REQUESTS_PER_SESSION, aiMarked, canRequestReview, effectiveScore, ensureReviewIndexes, overrideProblem, recomputeSessionScore, requestDto,
} from '../lib/review.js';
import { enqueueRaw, portalUrl, tickInBackground } from '../lib/scheduler.js';
import { log } from '../lib/logger.js';
import { emitEvent } from '../lib/webhooks.js';

const oid = (v) => (v && ObjectId.isValid(String(v)) && /^[a-f\d]{24}$/i.test(String(v)) ? new ObjectId(String(v)) : null);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Emails the reviewers of the candidate's organization (the platform admin for candidates outside one). */
async function notifyReviewers(db, { orgId, candidate, session }) {
  const reviewers = orgId
    ? (await db.collection('users').find({ orgId, role: 'recruiter' }).project({ email: 1 }).toArray()).map((u) => u.email)
    : [process.env.ADMIN_EMAIL].filter(Boolean);
  const title = session.examTitle ?? session.section ?? 'an assessment';
  const portal = portalUrl({});
  for (const to of reviewers.slice(0, 20)) {
    await enqueueRaw(db, {
      to,
      kind: 'review_request',
      subject: `Review requested: ${title}`,
      text: `${candidate?.displayName ?? 'A candidate'} asked for a review of their result in ${title}. Open the Reviews tab of the recruiter console: ${portal}`,
      html: `<p>${esc(candidate?.displayName ?? 'A candidate')} asked for a review of their result in <strong>${esc(title)}</strong>.</p><p>Open the <strong>Reviews</strong> tab of the <a href="${esc(portal)}">recruiter console</a>.</p>`,
    });
  }
  void tickInBackground();
}

// =========================================================================== candidate

export const candidateReviews = express.Router();
candidateReviews.use(requireAuth, requireRole('candidate'));

candidateReviews.post('/', asyncHandler(async (req, res) => {
  const sessionId = oid(req.body?.sessionId);
  if (!sessionId) return res.status(400).json({ error: 'invalid_input', detail: 'sessionId is required.' });
  const questionId = req.body?.questionId ? oid(req.body.questionId) : null;
  if (req.body?.questionId && !questionId) return res.status(400).json({ error: 'invalid_input', detail: 'questionId is not valid.' });
  const message = String(req.body?.message ?? '').trim();
  if (message.length < 10 || message.length > 2000) return res.status(400).json({ error: 'invalid_input', detail: 'Explain what should be looked at again (10 to 2000 characters).' });

  const db = await getDb();
  await ensureReviewIndexes(db);
  const me = new ObjectId(req.userId);
  const session = await db.collection('examSessions').findOne({ _id: sessionId, userId: me });
  if (!session) return res.status(404).json({ error: 'not_found' });
  if (!canRequestReview(session)) return res.status(409).json({ error: 'not_final', detail: 'You can ask for a review once your result is final.' });
  if (questionId) {
    const answered = await db.collection('examResponses').findOne({ sessionId, questionId }, { projection: { _id: 1 } });
    if (!answered) return res.status(404).json({ error: 'not_found', detail: 'That question is not part of your answers.' });
  }
  if (await db.collection('reviewRequests').countDocuments({ sessionId }) >= MAX_REQUESTS_PER_SESSION) {
    return res.status(429).json({ error: 'too_many_requests', detail: 'This result already has the most review requests allowed.' });
  }
  const candidate = await db.collection('users').findOne({ _id: me }, { projection: { orgId: 1, displayName: 1 } });
  const doc = { _id: new ObjectId(), sessionId, userId: me, orgId: candidate?.orgId ?? null, questionId, message, status: 'open', createdAt: new Date() };
  try {
    await db.collection('reviewRequests').insertOne(doc);
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ error: 'already_requested', detail: 'A review of this is already pending.' });
    throw err;
  }
  await notifyReviewers(db, { orgId: doc.orgId, candidate, session }).catch((err) => log.warn('review notification failed', { error: err.message }));
  res.status(201).json({ request: requestDto(doc) });
}));

candidateReviews.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  const filter = { userId: new ObjectId(req.userId) };
  const sessionId = oid(req.query.sessionId);
  if (sessionId) filter.sessionId = sessionId;
  const rows = await db.collection('reviewRequests').find(filter).sort({ createdAt: -1 }).limit(100).toArray();
  res.json({ requests: rows.map((r) => requestDto(r)) });
}));

// =========================================================================== recruiter

export const adminReviews = express.Router();
adminReviews.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

/** The session, if its candidate is in the recruiter's organization (any for the platform admin). */
async function loadScopedSession(db, req, id) {
  const sessionId = oid(id);
  if (!sessionId) return null;
  const session = await db.collection('examSessions').findOne({ _id: sessionId });
  if (!session) return null;
  const candidate = await db.collection('users').findOne({ _id: session.userId, ...studentScope(req) }, { projection: { displayName: 1, email: 1, orgId: 1 } });
  return candidate ? { session, candidate } : null;
}

adminReviews.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  const status = req.query.status === 'resolved' ? 'resolved' : req.query.status === 'all' ? null : 'open';
  const filter = { ...(status ? { status } : {}), ...(req.orgId ? { orgId: new ObjectId(req.orgId) } : {}) };
  const rows = await db.collection('reviewRequests').find(filter).sort({ createdAt: -1 }).limit(200).toArray();
  const [users, sessions] = await Promise.all([
    db.collection('users').find({ _id: { $in: [...new Set(rows.map((r) => String(r.userId)))].map((id) => new ObjectId(id)) } }).project({ displayName: 1, email: 1 }).toArray(),
    db.collection('examSessions').find({ _id: { $in: rows.map((r) => r.sessionId) } }).project({ examTitle: 1, section: 1 }).toArray(),
  ]);
  const uBy = new Map(users.map((u) => [String(u._id), u]));
  const sBy = new Map(sessions.map((s) => [String(s._id), s]));
  res.json({
    requests: rows.map((r) => requestDto(r, {
      candidate: { name: uBy.get(String(r.userId))?.displayName ?? '', email: uBy.get(String(r.userId))?.email ?? '' },
      exam: sBy.get(String(r.sessionId))?.examTitle ?? sBy.get(String(r.sessionId))?.section ?? null,
    })),
    open: await db.collection('reviewRequests').countDocuments({ status: 'open', ...(req.orgId ? { orgId: new ObjectId(req.orgId) } : {}) }),
  });
}));

// Everything a reviewer needs for one session: each answer with its key points, the AI mark and feedback, any override.
adminReviews.get('/sessions/:id', asyncHandler(async (req, res) => {
  const db = await getDb();
  const found = await loadScopedSession(db, req, req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const { session, candidate } = found;
  const responses = await db.collection('examResponses').find({ sessionId: session._id }).toArray();
  const ids = Array.isArray(session.questionIds) && session.questionIds.length ? session.questionIds : responses.map((r) => r.questionId);
  const [questions, requests] = await Promise.all([
    db.collection('questionBank').find({ _id: { $in: ids } }).project({ prompt: 1, correctAnswer: 1, points: 1, qtype: 1, answerType: 1, category: 1 }).toArray(),
    db.collection('reviewRequests').find({ sessionId: session._id }).sort({ createdAt: -1 }).toArray(),
  ]);
  const rBy = new Map(responses.map((r) => [String(r.questionId), r]));
  const order = new Map(ids.map((id, i) => [String(id), i]));
  res.json({
    session: {
      id: String(session._id), status: session.status, examTitle: session.examTitle ?? null, section: session.section ?? null,
      score: session.scheduledScore ?? null, pct: session.section === 'scheduled' ? session.scheduledPct ?? null : session.overallPct ?? null,
      reviewedAt: session.reviewedAt ?? null, final: canRequestReview(session),
    },
    candidate: { id: String(session.userId), name: candidate.displayName ?? '', email: candidate.email ?? '' },
    answers: questions
      .sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0))
      .map((q) => {
        const r = rBy.get(String(q._id));
        return {
          questionId: String(q._id),
          prompt: promptText(q.prompt),
          keyPoints: q.correctAnswer ?? null,
          maxScore: Number(q.points ?? 0),
          reviewable: aiMarked(q),
          answer: r?.answer ?? '',
          aiScore: r ? Number(r.score ?? 0) : null,
          aiFeedback: r?.aiFeedback ?? null,
          override: r?.review ? { score: r.review.score, reason: r.review.reason, by: r.review.byLabel ?? null, at: r.review.at } : null,
          effectiveScore: r ? effectiveScore(r) : 0,
        };
      }),
    requests: requests.map((r) => requestDto(r)),
  });
}));

adminReviews.post('/sessions/:id/override', asyncHandler(async (req, res) => {
  const db = await getDb();
  const found = await loadScopedSession(db, req, req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const { session, candidate } = found;
  if (!canRequestReview(session)) return res.status(409).json({ error: 'not_final', detail: 'Scores can be reviewed once the attempt is submitted and its window has closed.' });
  const questionId = oid(req.body?.questionId);
  if (!questionId) return res.status(400).json({ error: 'invalid_input', detail: 'questionId is required.' });
  const onPaper = !Array.isArray(session.questionIds) || session.questionIds.some((id) => String(id) === String(questionId));
  const question = onPaper ? await db.collection('questionBank').findOne({ _id: questionId }, { projection: { points: 1, qtype: 1 } }) : null;
  const response = question ? await db.collection('examResponses').findOne({ sessionId: session._id, questionId }) : null;
  if (!question || !response) return res.status(404).json({ error: 'not_found', detail: 'That answer is not part of this attempt.' });
  if (!aiMarked(question)) return res.status(400).json({ error: 'not_reviewable', detail: 'Multiple-choice answers are marked exactly and are not reviewed.' });
  const score = typeof req.body?.score === 'string' ? Number(req.body.score) : req.body?.score;
  const problem = overrideProblem({ score, reason: req.body?.reason }, question);
  if (problem) return res.status(400).json({ error: 'invalid_input', detail: problem });

  const reviewer = await db.collection('users').findOne({ _id: oid(req.userId) }, { projection: { email: 1 } });
  const before = effectiveScore(response);
  const review = { score, reason: String(req.body.reason).trim().slice(0, 1000), by: oid(req.userId), byLabel: reviewer?.email ?? 'Platform admin', at: new Date() };
  await db.collection('examResponses').updateOne({ _id: response._id }, { $set: { review }, $push: { reviewHistory: { ...review, previous: before } } });
  const totals = await recomputeSessionScore(db, session);
  await recordAudit(db, req, {
    action: 'score.override',
    orgId: candidate.orgId,
    target: { type: 'response', id: response._id, label: `${candidate.email ?? ''} · ${session.examTitle ?? session.section ?? ''}` },
    before: { score: before, aiScore: Number(response.score ?? 0) },
    after: { score, sessionPct: totals.pct },
    note: review.reason,
  });
  res.json({ ok: true, effectiveScore: score, aiScore: Number(response.score ?? 0), session: totals });
}));

adminReviews.post('/:id/resolve', asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const decision = ['upheld', 'changed'].includes(req.body?.decision) ? req.body.decision : null;
  const note = String(req.body?.note ?? '').trim();
  if (!decision) return res.status(400).json({ error: 'invalid_input', detail: 'decision must be "upheld" or "changed".' });
  if (note.length < 5) return res.status(400).json({ error: 'invalid_input', detail: 'Tell the candidate what was decided (at least 5 characters).' });
  const db = await getDb();
  const request = await db.collection('reviewRequests').findOne({ _id: id, ...(req.orgId ? { orgId: new ObjectId(req.orgId) } : {}) });
  if (!request) return res.status(404).json({ error: 'not_found' });
  if (request.status !== 'open') return res.status(409).json({ error: 'already_resolved' });
  if (decision === 'changed') {
    const filter = { sessionId: request.sessionId, 'review.at': { $gte: request.createdAt }, ...(request.questionId ? { questionId: request.questionId } : {}) };
    if (!(await db.collection('examResponses').findOne(filter, { projection: { _id: 1 } }))) {
      return res.status(409).json({ error: 'no_change', detail: 'Change the score first, then resolve the request as changed.' });
    }
  }
  const r = await db.collection('reviewRequests').updateOne(
    { _id: id, status: 'open' },
    { $set: { status: 'resolved', decision, resolutionNote: note.slice(0, 1000), resolvedAt: new Date(), resolvedBy: oid(req.userId) } },
  );
  if (!r.modifiedCount) return res.status(409).json({ error: 'already_resolved' });
  await recordAudit(db, req, {
    action: 'review.resolve',
    orgId: request.orgId,
    target: { type: 'review_request', id },
    after: { decision },
    note,
  });
  const session = await db.collection('examSessions').findOne({ _id: request.sessionId }, { projection: { scheduledExamId: 1, scheduledPct: 1, overallPct: 1 } });
  await emitEvent(db, request.orgId, 'review.completed', {
    reviewRequestId: String(id), sessionId: String(request.sessionId), candidateId: String(request.userId), examId: session?.scheduledExamId ? String(session.scheduledExamId) : null,
    decision, pct: session?.scheduledPct ?? session?.overallPct ?? null, resolvedAt: new Date(),
  }, `review.completed:${id}`);
  res.json({ ok: true });
}));
