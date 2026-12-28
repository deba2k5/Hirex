// Skill-gap reports: a student's score per topic across their finished attempts, against their cohort.
// A topic is a question's category within its section (round); subtopics roll up into it. Scores are the
// effective marks (a reviewer's override wins). A scheduled exam counts only once its answer key is open, so a
// report never hints at answers early. Cohort figures need MIN_COHORT other students with data on the topic,
// so no one student's result can be read from them.
import { FINISHED } from './placement.js';

export const MIN_COHORT = 5;
export const MIN_QUESTIONS = 3;
const SECTION_LABEL = {
  english: 'English', aptitude: 'Aptitude', ai_technical: 'AI & Technical', coding1: 'Coding I', coding2: 'Coding II',
  technical_interview: 'Technical interview', scheduled: 'Scheduled exams',
};
export const PRACTICE_SECTIONS = ['english', 'aptitude', 'ai_technical', 'coding1', 'coding2', 'technical_interview'];
const pctOf = (score, max) => (max > 0 ? Math.round((score / max) * 1000) / 10 : null);
export const level = (pct) => (pct === null ? null : pct >= 75 ? 'strong' : pct >= 50 ? 'developing' : 'gap');

/** Has this session's answer key opened? Practice sessions always have. */
export function keyOpen(s, now = Date.now()) {
  if (!FINISHED.includes(s.status)) return false;
  if (!s.scheduledExamId) return true;
  const closes = Math.max(s.deadlineAt ? new Date(s.deadlineAt).getTime() : 0, s.keyRevealAt ? new Date(s.keyRevealAt).getTime() : 0);
  return !closes || now > closes + 60_000;
}

/**
 * Per-user topic totals for these users. Returns Map(userId -> Map(topicKey -> { section, topic, score, max, n, subs: Map })).
 */
export async function topicTotals(db, userIds, now = Date.now()) {
  const out = new Map();
  if (!userIds.length) return { totals: out, sessions: new Map() };
  const sessions = (await db.collection('examSessions').find({ userId: { $in: userIds }, status: { $in: FINISHED } })
    .project({ userId: 1, status: 1, scheduledExamId: 1, deadlineAt: 1, keyRevealAt: 1 }).toArray()).filter((s) => keyOpen(s, now));
  const userBySession = new Map(sessions.map((s) => [String(s._id), String(s.userId)]));
  const sessionCount = new Map();
  for (const s of sessions) sessionCount.set(String(s.userId), (sessionCount.get(String(s.userId)) ?? 0) + 1);
  if (!sessions.length) return { totals: out, sessions: sessionCount };
  const responses = await db.collection('examResponses').find({ sessionId: { $in: sessions.map((s) => s._id) } })
    .project({ sessionId: 1, questionId: 1, score: 1, 'review.score': 1 }).toArray();
  const questions = new Map((await db.collection('questionBank').find({ _id: { $in: responses.map((r) => r.questionId) } })
    .project({ round: 1, category: 1, subtopic: 1, points: 1 }).toArray()).map((q) => [String(q._id), q]));
  for (const r of responses) {
    const q = questions.get(String(r.questionId));
    const points = Number(q?.points ?? 0);
    if (!q || !(points > 0)) continue;
    const uid = userBySession.get(String(r.sessionId));
    const section = q.round || 'other';
    const topic = String(q.category || SECTION_LABEL[section] || section).trim();
    const key = `${section}::${topic.toLowerCase()}`;
    const eff = typeof r.review?.score === 'number' ? r.review.score : Number(r.score ?? 0);
    const score = Math.max(0, Math.min(points, Number.isFinite(eff) ? eff : 0));
    if (!out.has(uid)) out.set(uid, new Map());
    const topics = out.get(uid);
    const t = topics.get(key) ?? { section, topic, score: 0, max: 0, n: 0, subs: new Map() };
    t.score += score; t.max += points; t.n += 1;
    const subName = String(q.subtopic || 'General').trim();
    const sub = t.subs.get(subName) ?? { score: 0, max: 0, n: 0 };
    sub.score += score; sub.max += points; sub.n += 1;
    t.subs.set(subName, sub);
    topics.set(key, t);
  }
  return { totals: out, sessions: sessionCount };
}

/** Average topic percentage over a group of users, only where at least MIN_COHORT of them have data. */
export function cohortAverages(totals, userIds) {
  const acc = new Map();
  for (const uid of userIds) {
    for (const [key, t] of totals.get(uid) ?? []) {
      const pct = pctOf(t.score, t.max);
      if (pct === null) continue;
      const a = acc.get(key) ?? { section: t.section, topic: t.topic, sum: 0, students: 0 };
      a.sum += pct; a.students += 1;
      acc.set(key, a);
    }
  }
  const out = new Map();
  for (const [key, a] of acc) if (a.students >= MIN_COHORT) out.set(key, { section: a.section, topic: a.topic, pct: Math.round((a.sum / a.students) * 10) / 10, students: a.students });
  return out;
}

/** One student's report from their totals and (optionally) their cohort's averages. */
export function studentReport(mine, cohort, { cohortLabel = null, sessions = 0 } = {}) {
  const topics = [...(mine ?? new Map()).entries()].map(([key, t]) => {
    const pct = pctOf(t.score, t.max);
    const c = cohort?.get(key) ?? null;
    return {
      key,
      section: t.section,
      sectionLabel: SECTION_LABEL[t.section] ?? t.section,
      topic: t.topic,
      pct,
      questions: t.n,
      level: level(pct),
      cohortPct: c ? c.pct : null,
      delta: c && pct !== null ? Math.round((pct - c.pct) * 10) / 10 : null,
      subtopics: [...t.subs.entries()].map(([name, s]) => ({ name, pct: pctOf(s.score, s.max), questions: s.n })).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0)),
    };
  }).sort((a, b) => a.sectionLabel.localeCompare(b.sectionLabel) || (a.pct ?? 0) - (b.pct ?? 0));
  const enough = topics.filter((t) => t.questions >= MIN_QUESTIONS);
  // gaps: weakest first, by how far below the cohort when there is one, else by score
  const gapScore = (t) => (t.delta !== null ? t.delta : t.pct - 75);
  const gaps = enough.filter((t) => t.pct < 75 || (t.delta !== null && t.delta < -10)).sort((a, b) => gapScore(a) - gapScore(b)).slice(0, 3)
    .map((t) => ({
      ...t,
      practice: PRACTICE_SECTIONS.includes(t.section) ? t.section : null,
      focus: t.subtopics.filter((s) => s.name !== 'General' && (s.pct ?? 0) < 75).slice(0, 3).map((s) => s.name),
    }));
  const gapKeys = new Set(gaps.map((g) => g.key));
  const strengths = enough.filter((t) => !gapKeys.has(t.key) && t.pct >= 70).sort((a, b) => b.pct - a.pct || (b.delta ?? 0) - (a.delta ?? 0)).slice(0, 3);
  return { topics, gaps, strengths, cohort: cohortLabel, sessions, minQuestions: MIN_QUESTIONS, minCohort: MIN_COHORT };
}
