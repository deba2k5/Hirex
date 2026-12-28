// Human review of AI-marked answers, and candidates' requests for review.
// The AI's mark stays in examResponses.score; a reviewer's override is stored beside it in `review`,
// so reports can always show both. See docs/REVIEW.md.

export const DONE = ['submitted', 'auto_submitted'];
const WINDOW_GRACE_MS = 60_000;
export const MAX_REQUESTS_PER_SESSION = 20;

/** The score that counts: a reviewer's override when there is one, otherwise the automatic mark. */
export const effectiveScore = (response) => (typeof response?.review?.score === 'number' ? response.review.score : Number(response?.score ?? 0));

/** Answers marked by the AI or by text similarity. Multiple choice is marked exactly, so it is not reviewed. */
export const aiMarked = (question) => question?.qtype !== 'mcq';

/** A candidate may ask for a review once their result is final and visible to them. */
export function canRequestReview(session, now = Date.now()) {
  if (!session || !DONE.includes(session.status)) return false;
  if (session.section === 'scheduled') {
    // keys and marks stay closed until the last accommodated candidate has finished too
    const closes = Math.max(session.deadlineAt ? new Date(session.deadlineAt).getTime() : 0, session.keyRevealAt ? new Date(session.keyRevealAt).getTime() : 0);
    if (closes && now <= closes + WINDOW_GRACE_MS) return false;
  }
  return true;
}

/** Validates a reviewer's override. Returns an error message, or null. */
export function overrideProblem({ score, reason }, question) {
  const points = Number(question?.points ?? 0);
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'Enter the new score as a number.';
  if (score < 0 || score > points) return `The score must be between 0 and ${points}.`;
  if (Math.round(score * 2) !== score * 2) return 'Use whole or half marks.';
  if (typeof reason !== 'string' || reason.trim().length < 5) return 'Give a reason for the change (at least 5 characters).';
  return null;
}

const SECTION_FIELDS = {
  english: ['englishScore', 'englishPct'],
  aptitude: ['aptitudeScore', 'aptitudePct'],
  ai_technical: ['aiTechnicalScore', 'aiTechnicalPct'],
  coding1: ['coding1Score', 'coding1Pct'],
  coding2: ['coding2Score', 'coding2Pct'],
  technical_interview: ['technical_interviewScore', 'technical_interviewPct'],
};

/** Recomputes a finished session's total from effective scores and stores it. */
export async function recomputeSessionScore(db, session) {
  const ids = Array.isArray(session.questionIds) && session.questionIds.length ? session.questionIds : null;
  const responses = await db.collection('examResponses').find({ sessionId: session._id }).toArray();
  const questions = await db.collection('questionBank')
    .find(ids ? { _id: { $in: ids } } : { _id: { $in: responses.map((r) => r.questionId) } })
    .project({ points: 1 }).toArray();
  const byQ = new Map(responses.map((r) => [String(r.questionId), r]));
  const maxScore = questions.reduce((s, q) => s + Number(q.points ?? 0), 0);
  const score = Math.round(questions.reduce((s, q) => s + effectiveScore(byQ.get(String(q._id))), 0) * 10) / 10;
  const pct = maxScore ? Math.round((score / maxScore) * 100) : 0;
  const set = { overallPct: pct, reviewedAt: new Date() };
  if (session.section === 'scheduled') Object.assign(set, { scheduledScore: score, scheduledPct: pct, scheduledMax: maxScore });
  else if (SECTION_FIELDS[session.section]) {
    const [s, p] = SECTION_FIELDS[session.section];
    Object.assign(set, { [s]: score, [p]: pct });
  }
  await db.collection('examSessions').updateOne({ _id: session._id }, { $set: set });
  return { score, maxScore, pct };
}

let indexed = null;
export function ensureReviewIndexes(db) {
  indexed ??= Promise.all([
    // one open request per answer (questionId null = the whole result)
    db.collection('reviewRequests').createIndex({ sessionId: 1, questionId: 1 }, { unique: true, partialFilterExpression: { status: 'open' } }),
    db.collection('reviewRequests').createIndex({ orgId: 1, status: 1, createdAt: -1 }),
    db.collection('reviewRequests').createIndex({ userId: 1, createdAt: -1 }),
  ]).catch((err) => { indexed = null; throw err; });
  return indexed;
}

export const requestDto = (r, extra = {}) => ({
  id: String(r._id),
  sessionId: String(r.sessionId),
  questionId: r.questionId ? String(r.questionId) : null,
  message: r.message,
  status: r.status,
  decision: r.decision ?? null,
  resolutionNote: r.resolutionNote ?? null,
  createdAt: r.createdAt,
  resolvedAt: r.resolvedAt ?? null,
  ...extra,
});
