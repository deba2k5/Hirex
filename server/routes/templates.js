// Assessment templates and the question bank (recruiter console). See docs/TEMPLATES.md.
//   /api/admin/templates                     list, create (inline questions or from an exam)
//   /api/admin/templates/:id                 read with preview, edit (new version), clone, archive, restore
//   /api/admin/templates/:id/schedule        create a draft exam from the template's latest questions
//   /api/admin/templates/questions/:key      edit a bank question (saved as a new version)
// Everything is scoped to the recruiter's organization.
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { examScope, recruiterScope } from '../lib/orgs.js';
import {
  MAX_TEMPLATE_QUESTIONS, addBankQuestions, bankQuestionDto, editBankQuestion, ensureTemplateIndexes, latestQuestions, readTemplateInput, templateDto, templatePreview,
} from '../lib/templates.js';
import { storeQuestions } from './scheduledExams.js';

export const templates = express.Router();
templates.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

const oid = (v) => (v && /^[a-f\d]{24}$/i.test(String(v)) ? new ObjectId(String(v)) : null);
const orgOf = (req) => (req.orgId ? new ObjectId(req.orgId) : null);
const scope = (req) => ({ orgId: orgOf(req) });

/** The questions of an exam the recruiter can see, in the bank's shape. */
async function examQuestions(db, req, examId) {
  const exam = oid(examId) ? await db.collection('scheduledExams').findOne({ _id: oid(examId), ...examScope(req) }) : null;
  if (!exam) return null;
  const rows = await db.collection('questionBank').find({ paperId: exam._id }).sort({ order: 1 }).toArray();
  return {
    exam,
    questions: rows.map((q) => ({
      type: q.answerType ?? (q.qtype === 'mcq' ? 'mcq' : 'descriptive'), prompt: q.prompt, options: q.options ?? [], answer: q.correctAnswer ?? '',
      answerSource: q.answerSource ?? 'paper', points: q.points, section: q.category ?? null, explanation: q.explanation ?? null,
    })),
  };
}

async function loadTemplate(req, res, next) {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const tpl = await db.collection('examTemplates').findOne({ _id: id, ...scope(req) });
  if (!tpl) return res.status(404).json({ error: 'not_found' });
  Object.assign(req, { db, tpl });
  next();
}

templates.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  await ensureTemplateIndexes(db);
  const status = req.query.status === 'archived' ? 'archived' : 'active';
  const rows = await db.collection('examTemplates').find({ ...scope(req), status }).sort({ updatedAt: -1 }).limit(200).toArray();
  res.json({ templates: rows.map((t) => templateDto(t)) });
}));

templates.post('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  await ensureTemplateIndexes(db);
  let defaults = {};
  let questions = Array.isArray(req.body?.questions) ? req.body.questions : [];
  if (req.body?.fromExamId) {
    const found = await examQuestions(db, req, req.body.fromExamId);
    if (!found) return res.status(404).json({ error: 'not_found', detail: 'That exam was not found.' });
    questions = found.questions;
    const e = found.exam;
    defaults = { name: req.body?.name ?? `${e.title} template`, durationMin: e.durationMin, examType: e.examType, lateEntryMin: e.lateEntryMin, shuffle: e.shuffle, notes: e.notes, timezone: e.timezone };
  }
  const { value, error } = readTemplateInput({ ...defaults, ...req.body, name: req.body?.name ?? defaults.name });
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  if (questions.length > MAX_TEMPLATE_QUESTIONS) return res.status(400).json({ error: 'invalid_input', detail: `A template can have at most ${MAX_TEMPLATE_QUESTIONS} questions.` });
  const keys = await addBankQuestions(db, orgOf(req), oid(req.userId), questions);
  const now = new Date();
  const doc = {
    _id: new ObjectId(), ...scope(req), ...value, questionKeys: keys, version: 1, status: 'active',
    createdBy: oid(req.userId), createdAt: now, updatedAt: now, ...(req.body?.fromExamId ? { fromExamId: oid(req.body.fromExamId) } : {}),
  };
  await db.collection('examTemplates').insertOne(doc);
  res.status(201).json({ template: templateDto(doc) });
}));

templates.get('/:id', asyncHandler(loadTemplate), asyncHandler(async (req, res) => {
  const { questions, unavailable } = await latestQuestions(req.db, orgOf(req), req.tpl.questionKeys ?? []);
  res.json({ template: templateDto(req.tpl), preview: templatePreview(req.tpl, questions, unavailable), questions: questions.map(bankQuestionDto) });
}));

// Rename, change settings, or reorder / remove / add questions. Each change is a new template version.
templates.patch('/:id', asyncHandler(loadTemplate), asyncHandler(async (req, res) => {
  const { db, tpl } = req;
  if (tpl.status === 'archived') return res.status(409).json({ error: 'archived', detail: 'Restore the template before editing it.' });
  const { value, error } = readTemplateInput(req.body ?? {}, { partial: true });
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  const set = { ...value };
  if (Array.isArray(req.body?.questionKeys)) {
    // only keys the template already has may be kept, in any order
    const own = new Set(tpl.questionKeys ?? []);
    set.questionKeys = [...new Set(req.body.questionKeys.map(String))].filter((k) => own.has(k));
  }
  if (Array.isArray(req.body?.addQuestions) && req.body.addQuestions.length) {
    const added = await addBankQuestions(db, orgOf(req), oid(req.userId), req.body.addQuestions);
    set.questionKeys = [...(set.questionKeys ?? tpl.questionKeys ?? []), ...added];
  }
  if ((set.questionKeys?.length ?? 0) > MAX_TEMPLATE_QUESTIONS) return res.status(400).json({ error: 'invalid_input', detail: `A template can have at most ${MAX_TEMPLATE_QUESTIONS} questions.` });
  if (!Object.keys(set).length) return res.status(400).json({ error: 'invalid_input', detail: 'Nothing to change.' });
  const r = await db.collection('examTemplates').findOneAndUpdate(
    { _id: tpl._id, version: tpl.version },
    { $set: { ...set, updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' },
  );
  const fresh = r?.value !== undefined ? r.value : r;
  if (!fresh?._id) return res.status(409).json({ error: 'conflict', detail: 'The template changed meanwhile. Reload and try again.' });
  res.json({ template: templateDto(fresh) });
}));

templates.post('/:id/clone', asyncHandler(loadTemplate), asyncHandler(async (req, res) => {
  const { db, tpl } = req;
  const { questions } = await latestQuestions(db, orgOf(req), tpl.questionKeys ?? []);
  // the clone gets its own copies, so editing either one never changes the other
  const keys = await addBankQuestions(db, orgOf(req), oid(req.userId), questions.map(bankQuestionDto));
  const name = String(req.body?.name ?? `${tpl.name} (copy)`).trim().slice(0, 120);
  const now = new Date();
  const { _id: _ignored, ...rest } = tpl;
  const doc = { ...rest, _id: new ObjectId(), name, questionKeys: keys, version: 1, status: 'active', clonedFrom: tpl._id, createdBy: oid(req.userId), createdAt: now, updatedAt: now };
  await db.collection('examTemplates').insertOne(doc);
  res.status(201).json({ template: templateDto(doc) });
}));

for (const [path, status] of [['archive', 'archived'], ['restore', 'active']]) {
  templates.post(`/:id/${path}`, asyncHandler(loadTemplate), asyncHandler(async (req, res) => {
    await req.db.collection('examTemplates').updateOne({ _id: req.tpl._id }, { $set: { status, updatedAt: new Date() } });
    res.json({ ok: true, status });
  }));
}

// A draft exam from the template. Questions are copied, so later template or bank edits never reach it.
templates.post('/:id/schedule', asyncHandler(loadTemplate), asyncHandler(async (req, res) => {
  const { db, tpl } = req;
  if (tpl.status === 'archived') return res.status(409).json({ error: 'archived', detail: 'Restore the template first.' });
  const startAt = new Date(req.body?.startAt);
  if (Number.isNaN(startAt.getTime())) return res.status(400).json({ error: 'invalid_input', detail: 'Pick a valid start date and time.' });
  const title = String(req.body?.title ?? tpl.name).replace(/\s+/g, ' ').trim();
  if (title.length < 3 || title.length > 140) return res.status(400).json({ error: 'invalid_input', detail: 'Give the exam a title (3 to 140 characters).' });
  const { questions, unavailable } = await latestQuestions(db, orgOf(req), tpl.questionKeys ?? []);
  if (!questions.length) return res.status(400).json({ error: 'invalid_input', detail: 'The template has no questions to schedule.' });
  const _id = new ObjectId();
  const { ids, totalPoints } = await storeQuestions(db, _id, questions.map(bankQuestionDto));
  const now = new Date();
  const timezone = typeof req.body?.timezone === 'string' && req.body.timezone ? req.body.timezone.slice(0, 60) : tpl.timezone ?? 'UTC';
  const exam = {
    _id, title, examType: tpl.examType ?? 'general', startAt, durationMin: tpl.durationMin, timezone, notes: tpl.notes ?? '', shuffle: Boolean(tpl.shuffle),
    lateEntryMin: tpl.lateEntryMin ?? 0, audience: { mode: 'all', userIds: [] }, reminder: { enabled: true, minutesBefore: 30, recipients: 'assigned', userIds: [], extraEmails: [] },
    announce: true, questionIds: ids, questionCount: ids.length, totalPoints, source: { fileName: `template: ${tpl.name}`.slice(0, 160), chars: null, engine: 'template' },
    status: 'draft', scheduleVersion: 1, mail: {}, portalUrl: null, orgId: orgOf(req), createdBy: oid(req.userId), createdAt: now, updatedAt: now,
    // which template and which question versions this exam was built from
    fromTemplate: { id: tpl._id, version: tpl.version, questions: questions.map((q) => ({ key: q.key, version: q.version })) },
  };
  await db.collection('scheduledExams').insertOne(exam);
  res.status(201).json({ examId: String(_id), status: 'draft', questionCount: ids.length, skipped: unavailable.length });
}));

templates.put('/questions/:key', asyncHandler(async (req, res) => {
  const db = await getDb();
  const r = await editBankQuestion(db, orgOf(req), String(req.params.key).slice(0, 40), req.body ?? {}, oid(req.userId));
  if (!r) return res.status(404).json({ error: 'not_found' });
  if (r.error) return res.status(409).json({ error: 'invalid_input', detail: r.error });
  res.json({ question: bankQuestionDto(r.question) });
}));

templates.get('/questions/:key/versions', asyncHandler(async (req, res) => {
  const db = await getDb();
  const rows = await db.collection('bankQuestions').find({ orgId: orgOf(req), key: String(req.params.key).slice(0, 40) }).sort({ version: -1 }).limit(50).toArray();
  if (!rows.length) return res.status(404).json({ error: 'not_found' });
  res.json({ versions: rows.map(bankQuestionDto) });
}));
