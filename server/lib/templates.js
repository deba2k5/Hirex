// Reusable assessment templates and a versioned question bank, per organization. See docs/TEMPLATES.md.
// A template lists question keys; each bank question keeps every version. Scheduling copies the latest
// versions into the exam's own paper, so editing a template or a question never changes an exam already
// scheduled, and the exam records which template and question versions it came from.
import { ObjectId } from 'mongodb';
import { normalizeQuestion } from './paperParser.js';

export const MAX_TEMPLATE_QUESTIONS = 200;
const orgFilter = (orgId) => ({ orgId: orgId ? new ObjectId(String(orgId)) : null });

let indexed = null;
export function ensureTemplateIndexes(db) {
  indexed ??= Promise.all([
    db.collection('bankQuestions').createIndex({ orgId: 1, key: 1, version: -1 }, { unique: true }),
    db.collection('bankQuestions').createIndex({ orgId: 1, latest: 1, archived: 1 }),
    db.collection('examTemplates').createIndex({ orgId: 1, status: 1, updatedAt: -1 }),
  ]).catch((err) => { indexed = null; throw err; });
  return indexed;
}

const bankFields = (q) => ({ type: q.type, prompt: q.prompt, options: q.options, answer: q.answer, answerSource: q.answerSource, points: q.points, section: q.section, explanation: q.explanation });

/** Adds questions to the bank as version 1 each. Returns their keys, in order. */
export async function addBankQuestions(db, orgId, userId, questions) {
  await ensureTemplateIndexes(db);
  const now = new Date();
  const docs = questions.map((raw, i) => normalizeQuestion(raw, i)).filter(Boolean).map((q) => ({
    _id: new ObjectId(), ...orgFilter(orgId), key: String(new ObjectId()), version: 1, latest: true, archived: false, ...bankFields(q), createdBy: userId, createdAt: now,
  }));
  if (docs.length) await db.collection('bankQuestions').insertMany(docs);
  return docs.map((d) => d.key);
}

/** The latest version of each key, in the order given. Missing or archived keys are reported, not returned. */
export async function latestQuestions(db, orgId, keys) {
  const rows = keys.length ? await db.collection('bankQuestions').find({ ...orgFilter(orgId), key: { $in: keys }, latest: true }).toArray() : [];
  const by = new Map(rows.map((r) => [r.key, r]));
  const questions = [];
  const unavailable = [];
  for (const k of keys) {
    const q = by.get(k);
    if (q && !q.archived) questions.push(q);
    else unavailable.push(k);
  }
  return { questions, unavailable };
}

/** Saves an edit as a new version. Earlier versions stay, so anything built from them is unaffected. */
export async function editBankQuestion(db, orgId, key, changes, userId) {
  const current = await db.collection('bankQuestions').findOne({ ...orgFilter(orgId), key, latest: true });
  if (!current) return null;
  const q = normalizeQuestion({ ...bankFields(current), ...changes, answerSource: 'admin' });
  if (!q) return { error: 'The question needs some text.' };
  const next = { _id: new ObjectId(), ...orgFilter(orgId), key, version: current.version + 1, latest: true, archived: changes.archived === true, ...bankFields(q), createdBy: userId, createdAt: new Date() };
  // the version number is unique per key: a parallel edit loses and is told to retry
  try {
    await db.collection('bankQuestions').insertOne(next);
  } catch (err) {
    if (err?.code === 11000) return { error: 'Someone else changed this question just now. Reload and try again.' };
    throw err;
  }
  await db.collection('bankQuestions').updateOne({ _id: current._id }, { $set: { latest: false } });
  return { question: next };
}

export const bankQuestionDto = (q) => ({
  key: q.key, version: q.version, type: q.type, prompt: q.prompt, options: q.options ?? [], answer: q.answer ?? '', answerSource: q.answerSource,
  points: q.points, section: q.section ?? null, explanation: q.explanation ?? null, archived: Boolean(q.archived), updatedAt: q.createdAt,
});

/** Timing, question counts by type and section ("rounds"), and scoring, before anything is scheduled. */
export function templatePreview(tpl, questions, unavailable = []) {
  const byType = { mcq: 0, short: 0, descriptive: 0 };
  const sections = new Map();
  let totalPoints = 0;
  for (const q of questions) {
    byType[q.type] = (byType[q.type] ?? 0) + 1;
    const s = q.section || 'General';
    const cur = sections.get(s) ?? { section: s, questions: 0, points: 0 };
    cur.questions += 1;
    cur.points = Math.round((cur.points + q.points) * 10) / 10;
    sections.set(s, cur);
    totalPoints += q.points;
  }
  const warnings = [];
  const noKey = questions.filter((q) => q.type === 'mcq' && !q.answer).length;
  if (noKey) warnings.push(`${noKey} multiple-choice question${noKey === 1 ? ' has' : 's have'} no correct option.`);
  if (unavailable.length) warnings.push(`${unavailable.length} question${unavailable.length === 1 ? ' was' : 's were'} archived and will be left out.`);
  if (!questions.length) warnings.push('The template has no questions.');
  return {
    durationMin: tpl.durationMin, lateEntryMin: tpl.lateEntryMin ?? 0, questionCount: questions.length, byType, sections: [...sections.values()],
    totalPoints: Math.round(totalPoints * 10) / 10, minutesPerQuestion: questions.length ? Math.round((tpl.durationMin / questions.length) * 10) / 10 : null, warnings,
  };
}

/** Template settings a recruiter can set. Returns { value } or { error }. */
export function readTemplateInput(b, { partial = false } = {}) {
  const out = {};
  if (!partial || b.name !== undefined) {
    const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
    if (name.length < 3 || name.length > 120) return { error: 'Name the template (3 to 120 characters).' };
    out.name = name;
  }
  if (b.description !== undefined) out.description = String(b.description ?? '').trim().slice(0, 500);
  if (!partial || b.durationMin !== undefined) {
    const n = Math.round(Number(b.durationMin ?? 60));
    if (!Number.isFinite(n) || n < 5 || n > 600) return { error: 'Duration must be between 5 and 600 minutes.' };
    out.durationMin = n;
  }
  if (b.examType !== undefined || !partial) out.examType = typeof b.examType === 'string' && b.examType ? b.examType.slice(0, 40) : 'general';
  if (b.lateEntryMin !== undefined) out.lateEntryMin = Math.max(0, Math.min(600, Math.round(Number(b.lateEntryMin) || 0)));
  if (b.shuffle !== undefined) out.shuffle = Boolean(b.shuffle);
  if (b.notes !== undefined) out.notes = String(b.notes ?? '').trim().slice(0, 1000);
  if (b.timezone !== undefined) out.timezone = typeof b.timezone === 'string' ? b.timezone.slice(0, 60) : 'UTC';
  return { value: out };
}

export const templateDto = (t, extra = {}) => ({
  id: String(t._id), name: t.name, description: t.description ?? '', examType: t.examType, durationMin: t.durationMin, lateEntryMin: t.lateEntryMin ?? 0,
  shuffle: Boolean(t.shuffle), notes: t.notes ?? '', timezone: t.timezone ?? 'UTC', questionCount: (t.questionKeys ?? []).length, version: t.version,
  status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt, clonedFrom: t.clonedFrom ? String(t.clonedFrom) : null, ...extra,
});
