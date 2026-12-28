// Read-only views for integrations (the versioned ATS API and the MCP tools).
// Only fields a recruiter already sees in the portal: never answers, answer keys, hidden tests or face data.
// `req` carries the organization from verified credentials; examScope/studentScope turn it into filters.
import { ObjectId } from 'mongodb';
import { examScope, studentScope } from './orgs.js';
import { examEnd, examPhase } from './scheduler.js';
import { countingFlags } from './flags.js';

const DONE = ['submitted', 'auto_submitted'];
export const MAX_LIMIT = 200;
const oid = (v) => (v && /^[a-f\d]{24}$/i.test(String(v)) ? new ObjectId(String(v)) : null);
const limitOf = (v, d = 50) => Math.min(MAX_LIMIT, Math.max(1, Math.round(Number(v)) || d));

export function examView(e, counts) {
  return {
    id: String(e._id), title: e.title, status: e.status, phase: examPhase(e), startAt: e.startAt, endAt: examEnd(e), durationMin: e.durationMin,
    questionCount: e.questionCount ?? 0, totalPoints: e.totalPoints ?? 0, audience: e.audience?.mode === 'selected' ? 'selected' : 'all',
    ...(counts ? { counts } : {}),
  };
}

async function audienceCount(db, req, e) {
  if (e.audience?.mode === 'selected') return (e.audience.userIds ?? []).length;
  return db.collection('users').countDocuments({ role: 'candidate', ...(e.orgId ? { orgId: e.orgId } : studentScope(req)) });
}

/** Exams in scope, newest first. Filters: status (draft|published|cancelled), from/to (start time), before (cursor). */
export async function listExams(db, req, { status, from, to, limit, before } = {}) {
  const filter = { ...examScope(req) };
  if (['draft', 'published', 'cancelled'].includes(status)) filter.status = status;
  const range = {};
  if (from && !Number.isNaN(Date.parse(from))) range.$gte = new Date(from);
  if (to && !Number.isNaN(Date.parse(to))) range.$lte = new Date(to);
  if (Object.keys(range).length) filter.startAt = range;
  if (oid(before)) filter._id = { $lt: oid(before) };
  const n = limitOf(limit);
  const rows = await db.collection('scheduledExams').find(filter).sort({ _id: -1 }).limit(n + 1).toArray();
  const page = rows.slice(0, n);
  const agg = page.length ? await db.collection('examSessions').aggregate([
    { $match: { scheduledExamId: { $in: page.map((e) => e._id) } } },
    { $group: { _id: '$scheduledExamId', started: { $sum: 1 }, submitted: { $sum: { $cond: [{ $in: ['$status', DONE] }, 1, 0] } } } },
  ]).toArray() : [];
  const by = new Map(agg.map((a) => [String(a._id), a]));
  const exams = await Promise.all(page.map(async (e) => examView(e, {
    assigned: await audienceCount(db, req, e), started: by.get(String(e._id))?.started ?? 0, submitted: by.get(String(e._id))?.submitted ?? 0,
  })));
  return { exams, nextBefore: rows.length > n ? String(page[page.length - 1]._id) : null };
}

/** One exam in scope, or null (another organization's exam id is indistinguishable from a missing one). */
export async function findExam(db, req, examId) {
  const id = oid(examId);
  return id ? db.collection('scheduledExams').findOne({ _id: id, ...examScope(req) }) : null;
}

export async function examProgress(db, req, examId) {
  const exam = await findExam(db, req, examId);
  if (!exam) return null;
  const sessions = await db.collection('examSessions').find({ scheduledExamId: exam._id }).project({ status: 1, scheduledPct: 1 }).toArray();
  const done = sessions.filter((s) => DONE.includes(s.status));
  const pcts = done.map((s) => s.scheduledPct).filter((p) => typeof p === 'number');
  const assigned = await audienceCount(db, req, exam);
  return {
    exam: examView(exam),
    counts: { assigned, notStarted: Math.max(0, assigned - sessions.length), started: sessions.length, inProgress: sessions.filter((s) => s.status === 'in_progress').length, submitted: done.length },
    scores: pcts.length ? { averagePct: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length), minPct: Math.min(...pcts), maxPct: Math.max(...pcts) } : null,
  };
}

/** The roster: who is assigned, their attempt status, score and number of integrity flags. */
export async function examCandidates(db, req, examId, { status, limit, offset } = {}) {
  const exam = await findExam(db, req, examId);
  if (!exam) return null;
  const orgScope = exam.orgId ? { orgId: exam.orgId } : studentScope(req);
  const users = await db.collection('users')
    .find({ role: 'candidate', ...orgScope, ...(exam.audience?.mode === 'selected' ? { _id: { $in: exam.audience.userIds ?? [] } } : {}) })
    .project({ email: 1, displayName: 1, department: 1, enrollmentNo: 1 }).sort({ _id: 1 }).toArray();
  const sessions = await db.collection('examSessions').find({ scheduledExamId: exam._id }).project({ userId: 1, status: 1, startedAt: 1, endedAt: 1, scheduledScore: 1, scheduledMax: 1, scheduledPct: 1 }).toArray();
  const flags = sessions.length ? await db.collection('violations').aggregate([{ $match: countingFlags({ sessionId: { $in: sessions.map((s) => s._id) } }) }, { $group: { _id: '$sessionId', n: { $sum: 1 } } }]).toArray() : [];
  const fBy = new Map(flags.map((f) => [String(f._id), f.n]));
  const sBy = new Map(sessions.map((s) => [String(s.userId), s]));
  let rows = users.map((u) => {
    const s = sBy.get(String(u._id));
    return {
      candidateId: String(u._id), name: u.displayName ?? '', email: u.email ?? '', department: u.department ?? '', enrollmentNo: u.enrollmentNo ?? '',
      status: s ? s.status : 'not_started', startedAt: s?.startedAt ?? null, endedAt: s?.endedAt ?? null,
      score: s?.scheduledScore ?? null, maxScore: s?.scheduledMax ?? exam.totalPoints ?? null, pct: s?.scheduledPct ?? null, integrityFlags: s ? fBy.get(String(s._id)) ?? 0 : 0,
    };
  });
  if (typeof status === 'string' && status) {
    const want = new Set(status.split(','));
    rows = rows.filter((r) => want.has(r.status));
  }
  const start = Math.max(0, Math.round(Number(offset)) || 0);
  const n = limitOf(limit, 100);
  return { exam: examView(exam), total: rows.length, offset: start, candidates: rows.slice(start, start + n) };
}

/** One candidate's scheduled-exam statuses, if the candidate is in scope. */
export async function candidateStatus(db, req, candidateId) {
  const id = oid(candidateId);
  if (!id) return null;
  const user = await db.collection('users').findOne({ _id: id, role: 'candidate', ...studentScope(req) }, { projection: { email: 1, displayName: 1 } });
  if (!user) return null;
  const sessions = await db.collection('examSessions').find({ userId: id, scheduledExamId: { $ne: null } }).project({ scheduledExamId: 1, status: 1, startedAt: 1, endedAt: 1, scheduledPct: 1 }).toArray();
  const exams = sessions.length ? await db.collection('scheduledExams').find({ _id: { $in: sessions.map((s) => s.scheduledExamId) }, ...examScope(req) }).project({ title: 1 }).toArray() : [];
  const eBy = new Map(exams.map((e) => [String(e._id), e]));
  return {
    candidate: { id: String(user._id), name: user.displayName ?? '', email: user.email ?? '' },
    exams: sessions.filter((s) => eBy.has(String(s.scheduledExamId))).map((s) => ({
      examId: String(s.scheduledExamId), title: eBy.get(String(s.scheduledExamId)).title, status: s.status, startedAt: s.startedAt ?? null, endedAt: s.endedAt ?? null, pct: s.scheduledPct ?? null,
    })),
  };
}
