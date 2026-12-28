// Scheduled exams built from an uploaded question paper.
//   /api/admin/exams  (recruiter)  import a paper, schedule, publish, mail, results
//   /api/admin/mail   (recruiter)  mail agent status, log, test message, run now
//   /api/scheduled    (candidate)  my exams, start / resume one
import express from 'express';
import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { cached } from '../lib/cache.js';
import { emitEvent } from '../lib/webhooks.js';
import { extractDocumentText } from '../lib/documentText.js';
import { trackLater } from '../lib/analytics.js';
import { normalizeQuestion, parsePaper } from '../lib/paperParser.js';
import { mailConfig, testEmail } from '../lib/mailer.js';
import {
  EXAM_TYPES, drainOutbox, enqueueExamMail, enqueueRaw, examEnd, examPhase, isAssigned, portalUrl, recipientsFor, runDueJobs, tickInBackground,
} from '../lib/scheduler.js';
import { examSessions } from '../lib/metrics.js';
import { recordAudit } from '../lib/audit.js';
import { accommodationDto, personalDeadline, readAccommodation, refreshKeyReveal } from '../lib/accommodations.js';
import { log } from '../lib/logger.js';
import { GATE_PENDING, rejoinStatus, scheduledFaceGateOn } from '../lib/faceGate.js';
import { countingFlags } from '../lib/flags.js';
import { examScope, recruiterScope, studentScope } from '../lib/orgs.js';
import { EXPORT_ROW_LIMIT, exportFileName, filterRoster, rosterCsv, safeFileBase, sortRoster } from '../lib/examExport.js';
import { examCalendar } from '../lib/calendar.js';

const oid = (v) => (ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);
const DONE = ['submitted', 'auto_submitted'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// what an exam audit event records about it: schedule and audience, never questions or keys
const auditView = (e) => ({
  title: e.title, status: e.status, startAt: e.startAt, durationMin: e.durationMin, timezone: e.timezone, lateEntryMin: e.lateEntryMin,
  audience: e.audience ? { mode: e.audience.mode, count: e.audience.mode === 'selected' ? (e.audience.userIds ?? []).length : null } : undefined,
  questionCount: e.questionCount,
});
const examTarget = (e) => ({ type: 'exam', id: e._id, label: e.title });

function validTimezone(tz) {
  if (typeof tz !== 'string' || !tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

const idList = (v) => (Array.isArray(v) ? [...new Set(v.map(String))].filter((x) => ObjectId.isValid(x)).slice(0, 20_000).map((x) => new ObjectId(x)) : []);
const emailList = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/))
  .map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)).slice(0, 2000);

/** Validate the editable fields of an exam. Returns { value, error }. */
function readExamInput(body, { partial = false } = {}) {
  const out = {};
  const b = body ?? {};
  if (!partial || b.title !== undefined) {
    const title = String(b.title ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (title.length < 3 || title.length > 140) return { error: 'Give the exam a title (3 to 140 characters).' };
    out.title = title;
  }
  if (!partial || b.examType !== undefined) {
    out.examType = EXAM_TYPES[b.examType] ? b.examType : 'general';
  }
  if (!partial || b.startAt !== undefined) {
    const d = new Date(b.startAt);
    if (Number.isNaN(d.getTime())) return { error: 'Pick a valid start date and time.' };
    out.startAt = d;
  }
  if (!partial || b.durationMin !== undefined) {
    const n = Math.round(Number(b.durationMin));
    if (!Number.isFinite(n) || n < 5 || n > 600) return { error: 'Duration must be between 5 and 600 minutes.' };
    out.durationMin = n;
  }
  if (!partial || b.timezone !== undefined) out.timezone = validTimezone(b.timezone);
  if (!partial || b.notes !== undefined) out.notes = String(b.notes ?? '').trim().slice(0, 1000);
  if (!partial || b.shuffle !== undefined) out.shuffle = Boolean(b.shuffle);
  if (!partial || b.lateEntryMin !== undefined) {
    const n = Math.round(Number(b.lateEntryMin ?? 0));
    out.lateEntryMin = Number.isFinite(n) && n > 0 ? Math.min(n, 600) : 0;
  }
  if (!partial || b.audience !== undefined) {
    const mode = b.audience?.mode === 'selected' ? 'selected' : 'all';
    const userIds = mode === 'selected' ? idList(b.audience?.userIds) : [];
    if (mode === 'selected' && !userIds.length) return { error: 'Choose at least one candidate, or assign the exam to all registered candidates.' };
    out.audience = { mode, userIds };
  }
  if (!partial || b.reminder !== undefined) {
    const r = b.reminder ?? {};
    const minutesBefore = Math.round(Number(r.minutesBefore ?? 30));
    out.reminder = {
      enabled: r.enabled !== false,
      minutesBefore: Number.isFinite(minutesBefore) ? Math.min(1440, Math.max(5, minutesBefore)) : 30,
      recipients: ['assigned', 'all', 'custom'].includes(r.recipients) ? r.recipients : 'assigned',
      userIds: idList(r.userIds),
      extraEmails: emailList(r.extraEmails),
    };
  }
  if (!partial || b.announce !== undefined) out.announce = b.announce !== false;
  if (b.questions !== undefined) {
    if (!Array.isArray(b.questions)) return { error: 'questions must be a list.' };
    const qs = b.questions.map((q, i) => normalizeQuestion(q, i)).filter(Boolean);
    if (!qs.length) return { error: 'The exam needs at least one question.' };
    if (qs.length > 200) return { error: 'An exam can have at most 200 questions.' };
    out.questions = qs;
  }
  return { value: out };
}

// "Start now" publishes with a start time of the moment the admin pressed it; allow a few minutes of slack for that.
const START_GRACE_MS = 5 * 60_000;
const startTooEarly = (startAt) => new Date(startAt).getTime() < Date.now() - START_GRACE_MS;

function publishProblems(exam, questions) {
  const problems = [];
  if (startTooEarly(exam.startAt)) problems.push('The start time has already passed. Pick a new time, or choose Start now.');
  if (new Date(exam.startAt).getTime() + exam.durationMin * 60_000 <= Date.now() + 60_000) problems.push('The exam would already be over. Pick a new start time.');
  if (!questions.length) problems.push('The exam has no questions.');
  const noKey = questions.filter((q) => q.qtype === 'mcq' && !q.correctAnswer).length;
  if (noKey) problems.push(`${noKey} multiple-choice question${noKey === 1 ? ' has' : 's have'} no correct option.`);
  return problems;
}

/** questionBank rows for a paper. They live in their own round, so they never mix into practice sections. */
export async function storeQuestions(db, examId, questions) {
  const general = await cached('company', 'general', 60_000, () => db.collection('companies').findOne({ slug: 'general', isActive: true }));
  if (!general) throw Object.assign(new Error('The general assessment company is not configured.'), { status: 503 });
  await db.collection('questionBank').deleteMany({ paperId: examId });
  const now = new Date();
  const docs = questions.map((q, i) => ({
    paperId: examId,
    companyId: general._id,
    round: 'scheduled',
    qtype: q.type === 'mcq' ? 'mcq' : 'behavioral',
    answerType: q.type,
    order: i,
    prompt: q.prompt,
    options: q.type === 'mcq' ? q.options : null,
    correctAnswer: q.answer || null,
    answerSource: q.answerSource,
    points: q.points,
    category: q.section || null,
    subtopic: q.type === 'mcq' ? 'Multiple choice' : q.type === 'short' ? 'Short answer' : 'Written answer',
    explanation: q.explanation || null,
    createdAt: now,
  }));
  const res = docs.length ? await db.collection('questionBank').insertMany(docs) : { insertedIds: {} };
  const ids = Object.values(res.insertedIds);
  return { ids, totalPoints: Math.round(questions.reduce((s, q) => s + q.points, 0) * 10) / 10 };
}

const questionRow = (q) => ({
  id: String(q._id),
  type: q.answerType ?? (q.qtype === 'mcq' ? 'mcq' : 'descriptive'),
  prompt: q.prompt,
  options: q.options ?? [],
  answer: q.correctAnswer ?? '',
  answerSource: q.answerSource ?? 'paper',
  points: q.points,
  section: q.category ?? null,
  explanation: q.explanation ?? null,
});

function examSummary(exam, extra = {}) {
  return {
    id: String(exam._id),
    title: exam.title,
    examType: exam.examType,
    examTypeLabel: EXAM_TYPES[exam.examType] ?? exam.examType,
    status: exam.status,
    phase: examPhase(exam),
    startAt: exam.startAt,
    endAt: examEnd(exam),
    durationMin: exam.durationMin,
    timezone: exam.timezone,
    notes: exam.notes ?? '',
    shuffle: Boolean(exam.shuffle),
    lateEntryMin: exam.lateEntryMin ?? 0,
    questionCount: exam.questionCount ?? 0,
    totalPoints: exam.totalPoints ?? 0,
    audience: { mode: exam.audience?.mode ?? 'all', userIds: (exam.audience?.userIds ?? []).map(String) },
    reminder: {
      enabled: exam.reminder?.enabled !== false,
      minutesBefore: exam.reminder?.minutesBefore ?? 30,
      recipients: exam.reminder?.recipients ?? 'assigned',
      userIds: (exam.reminder?.userIds ?? []).map(String),
      extraEmails: exam.reminder?.extraEmails ?? [],
    },
    announce: exam.announce !== false,
    source: exam.source ?? null,
    mail: {
      announcedAt: exam.mail?.announcedAt ?? null,
      announceCount: exam.mail?.announceCount ?? 0,
      reminderQueuedAt: exam.mail?.reminderVersion === exam.scheduleVersion ? exam.mail?.reminderQueuedAt ?? null : null,
      reminderCount: exam.mail?.reminderVersion === exam.scheduleVersion ? exam.mail?.reminderCount ?? 0 : 0,
    },
    createdAt: exam.createdAt,
    publishedAt: exam.publishedAt ?? null,
    ...extra,
  };
}

// =========================================================================== admin: exams

export const adminExams = express.Router();
adminExams.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

// AI reads the uploaded paper. Nothing is stored until the admin saves.
adminExams.post('/parse', asyncHandler(async (req, res) => {
  const { fileName = 'paper.txt', fileBase64, text, contentType, examType } = req.body ?? {};
  if (!fileBase64 && (typeof text !== 'string' || text.trim().length < 20)) {
    return res.status(400).json({ error: 'invalid_input', detail: 'Upload a PDF, DOCX or TXT question paper, or paste its text.' });
  }
  // For a PDF the browser also sends the text it read with pdf.js: the fallback if the server's PDF reader fails.
  const clientText = typeof req.body?.clientText === 'string' ? req.body.clientText.slice(0, 200000) : '';
  let body = '';
  try {
    body = await extractDocumentText({ fileName: String(fileName), fileBase64, text, contentType }, 'question paper');
  } catch (err) {
    if (!clientText.trim()) return res.status(err.status ?? 422).json({ error: 'paper_unreadable', detail: err.message });
    log.warn('paper read on the server failed, using the text read in the browser', { error: String(err?.message ?? err).slice(0, 300) });
  }
  if (String(body).replace(/\s+/g, '').length < 20 && clientText.trim()) body = clientText;
  if (String(body).replace(/\s+/g, '').length < 20) {
    return res.status(422).json({ error: 'paper_empty', detail: 'No selectable text was found. Scanned PDFs need OCR first; upload a text-based PDF, DOCX or TXT.' });
  }
  const t0 = Date.now();
  let parsed;
  try {
    parsed = await parsePaper(body, { examType: EXAM_TYPES[examType] ?? '' });
  } catch (err) {
    return res.status(err.status ?? 502).json({ error: 'parse_failed', detail: err.message });
  }
  log.info('question paper parsed', { engine: parsed.engine, questions: parsed.questions.length, chars: body.length, ms: Date.now() - t0 });
  res.json({ ...parsed, source: { fileName: fileBase64 ? String(fileName).slice(0, 160) : 'pasted text', chars: body.length } });
}));

adminExams.get('/', asyncHandler(async (req, res) => {
  void tickInBackground();
  const db = await getDb();
  const exams = await db.collection('scheduledExams').find(examScope(req)).sort({ startAt: -1 }).limit(300).toArray();
  const ids = exams.map((e) => e._id);
  const [sessionAgg, candidateCount] = await Promise.all([
    ids.length
      ? db.collection('examSessions').aggregate([
          { $match: { scheduledExamId: { $in: ids } } },
          { $group: { _id: '$scheduledExamId', started: { $sum: 1 }, submitted: { $sum: { $cond: [{ $in: ['$status', DONE] }, 1, 0] } }, avg: { $avg: '$scheduledPct' } } },
        ]).toArray()
      : [],
    db.collection('users').countDocuments({ role: 'candidate', ...studentScope(req) }),
  ]);
  const byExam = new Map(sessionAgg.map((a) => [String(a._id), a]));
  res.json({
    exams: exams.map((e) => {
      const a = byExam.get(String(e._id));
      return examSummary(e, {
        assigned: e.audience?.mode === 'all' ? candidateCount : e.audience?.userIds?.length ?? 0,
        started: a?.started ?? 0,
        submitted: a?.submitted ?? 0,
        averagePct: a?.avg == null ? null : Math.round(a.avg),
      });
    }),
    candidateCount,
    serverNow: new Date(),
  });
}));

// Save a new exam (draft), optionally publishing it at once.
adminExams.post('/', asyncHandler(async (req, res) => {
  const { value, error } = readExamInput(req.body);
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  if (!value.questions) return res.status(400).json({ error: 'invalid_input', detail: 'The exam needs at least one question.' });
  const db = await getDb();
  const now = new Date();
  const _id = new ObjectId();
  const { ids, totalPoints } = await storeQuestions(db, _id, value.questions);
  const origin = String(req.headers.origin || '').startsWith('http') ? String(req.headers.origin) : null;
  const exam = {
    _id,
    title: value.title,
    examType: value.examType,
    startAt: value.startAt,
    durationMin: value.durationMin,
    timezone: value.timezone,
    notes: value.notes,
    shuffle: value.shuffle,
    lateEntryMin: value.lateEntryMin,
    audience: value.audience,
    reminder: value.reminder,
    announce: value.announce,
    questionIds: ids,
    questionCount: ids.length,
    totalPoints,
    source: req.body?.source && typeof req.body.source === 'object'
      ? { fileName: String(req.body.source.fileName ?? '').slice(0, 160), chars: Number(req.body.source.chars) || null, engine: String(req.body.source.engine ?? '').slice(0, 10) }
      : null,
    status: 'draft',
    scheduleVersion: 1,
    mail: {},
    portalUrl: origin,
    orgId: req.orgId ? oid(req.orgId) : null,
    createdBy: oid(req.userId),
    createdAt: now,
    updatedAt: now,
  };
  await db.collection('scheduledExams').insertOne(exam);
  await recordAudit(db, req, { action: 'exam.create', orgId: exam.orgId, target: examTarget(exam), after: auditView(exam) });
  if (req.body?.publish) {
    const result = await publish(db, exam);
    if (result.error) return res.status(201).json({ exam: examSummary(exam), published: false, problems: result.problems });
    await recordAudit(db, req, { action: 'exam.publish', orgId: exam.orgId, target: examTarget(exam) });
    return res.status(201).json({ exam: examSummary(result.exam), published: true, mail: result.mail });
  }
  res.status(201).json({ exam: examSummary(exam), published: false });
}));

async function loadExam(req, res, next) {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const exam = await db.collection('scheduledExams').findOne({ _id: id, ...examScope(req) });
  if (!exam) return res.status(404).json({ error: 'not_found' });
  req.db = db;
  req.exam = exam;
  next();
}

/** Everyone assigned to the exam, with their attempt. Only fields a recruiter already sees: no answers, keys or face data. */
async function buildRoster(db, exam) {
  const sessions = await db.collection('examSessions').find({ scheduledExamId: exam._id }).project({ userId: 1, status: 1, startedAt: 1, endedAt: 1, scheduledScore: 1, scheduledPct: 1, scheduledMax: 1, integrityScore: 1 }).toArray();
  const orgScope = exam.orgId ? { orgId: exam.orgId } : {};
  const audienceUsers = exam.audience?.mode === 'all'
    ? await db.collection('users').find({ role: 'candidate', ...orgScope }).project({ email: 1, displayName: 1, department: 1, enrollmentNo: 1 }).toArray()
    : await db.collection('users').find({ _id: { $in: exam.audience?.userIds ?? [] }, role: 'candidate', ...orgScope }).project({ email: 1, displayName: 1, department: 1, enrollmentNo: 1 }).toArray();
  const sessionIds = sessions.map((s) => s._id);
  const flags = sessionIds.length
    ? await db.collection('violations').aggregate([{ $match: countingFlags({ sessionId: { $in: sessionIds } }) }, { $group: { _id: '$sessionId', n: { $sum: 1 } } }]).toArray()
    : [];
  const flagsBy = new Map(flags.map((f) => [String(f._id), f.n]));
  const sessionByUser = new Map(sessions.map((s) => [String(s.userId), s]));
  const roster = audienceUsers.map((u) => {
    const s = sessionByUser.get(String(u._id));
    return {
      userId: String(u._id),
      name: u.displayName ?? '',
      email: u.email ?? '',
      department: u.department ?? '',
      enrollmentNo: u.enrollmentNo ?? '',
      sessionId: s ? String(s._id) : null,
      status: s ? s.status : 'not_started',
      startedAt: s?.startedAt ?? null,
      endedAt: s?.endedAt ?? null,
      score: s?.scheduledScore ?? null,
      maxScore: s?.scheduledMax ?? exam.totalPoints ?? null,
      pct: s?.scheduledPct ?? null,
      violations: s ? flagsBy.get(String(s._id)) ?? 0 : 0,
      integrityScore: s?.integrityScore ?? null,
    };
  });
  return { roster, sessions };
}

adminExams.get('/:id', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  const [questions, { roster, sessions }, mailAgg, mailLog] = await Promise.all([
    db.collection('questionBank').find({ paperId: exam._id }).sort({ order: 1 }).toArray(),
    buildRoster(db, exam),
    db.collection('mailOutbox').aggregate([{ $match: { examId: exam._id } }, { $group: { _id: { kind: '$kind', status: '$status' }, n: { $sum: 1 } } }]).toArray(),
    db.collection('mailOutbox').find({ examId: exam._id }).project({ to: 1, name: 1, kind: 1, status: 1, error: 1, attempts: 1, createdAt: 1, sentAt: 1 }).sort({ createdAt: -1 }).limit(300).toArray(),
  ]);
  const mailStats = {};
  for (const m of mailAgg) {
    mailStats[m._id.kind] ??= {};
    mailStats[m._id.kind][m._id.status] = m.n;
  }
  res.json({
    exam: examSummary(exam, { assigned: roster.length, started: sessions.length, submitted: sessions.filter((s) => DONE.includes(s.status)).length }),
    questions: questions.map(questionRow),
    locked: sessions.length > 0,
    roster,
    mailStats,
    mailLog: mailLog.map((m) => ({ id: String(m._id), to: m.to, name: m.name, kind: m.kind, status: m.status, error: m.error, attempts: m.attempts, createdAt: m.createdAt, sentAt: m.sentAt })),
    mailConfigured: mailConfig().configured,
    serverNow: new Date(),
  });
}));

// Results CSV. loadExam scopes the exam to the recruiter's organization, so another institution's exam id is a 404.
// ?q= and ?status= (comma-separated) apply the same filters as the portal.
adminExams.get('/:id/results.csv', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { roster } = await buildRoster(req.db, req.exam);
  const rows = sortRoster(filterRoster(roster, { q: req.query.q, status: req.query.status }));
  if (rows.length > EXPORT_ROW_LIMIT) {
    return res.status(413).json({ error: 'too_many_rows', detail: `An export holds at most ${EXPORT_ROW_LIMIT} rows. Narrow it with a search or status filter.` });
  }
  const exportedAt = new Date();
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${exportFileName(req.exam.title, exportedAt)}"`,
    'Cache-Control': 'no-store',
    'X-Row-Count': String(rows.length),
  });
  res.send(rosterCsv(rows, exportedAt));
}));

adminExams.put('/:id', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  if (exam.status === 'cancelled') return res.status(409).json({ error: 'cancelled', detail: 'A cancelled exam cannot be edited. Duplicate it instead.' });
  const { value, error } = readExamInput(req.body, { partial: true });
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  const startedCount = await db.collection('examSessions').countDocuments({ scheduledExamId: exam._id });
  const set = { ...value, updatedAt: new Date() };
  delete set.questions;
  if (value.audience && startedCount) {
    const audienceKey = (audience) => JSON.stringify({ mode: audience?.mode === 'selected' ? 'selected' : 'all', userIds: (audience?.userIds ?? []).map(String).sort() });
    if (audienceKey(value.audience) !== audienceKey(exam.audience)) {
      return res.status(409).json({ error: 'locked', detail: 'Candidates have already started this exam, so its audience can no longer change.' });
    }
  }
  if (value.questions) {
    if (startedCount) return res.status(409).json({ error: 'locked', detail: 'Candidates have already started this exam, so its questions can no longer change.' });
    const { ids, totalPoints } = await storeQuestions(db, exam._id, value.questions);
    Object.assign(set, { questionIds: ids, questionCount: ids.length, totalPoints });
  }
  const timeChanged = (value.startAt && +value.startAt !== +new Date(exam.startAt)) || (value.durationMin && value.durationMin !== exam.durationMin);
  if (timeChanged && startedCount) return res.status(409).json({ error: 'locked', detail: 'Candidates have already started this exam, so its time can no longer change.' });
  const update = { $set: set };
  if (exam.status === 'published' && timeChanged) {
    if (startTooEarly(value.startAt ?? exam.startAt)) return res.status(400).json({ error: 'invalid_input', detail: 'The new start time has already passed.' });
    // new time: everybody is told, and the reminder clock restarts
    update.$inc = { scheduleVersion: 1 };
    set['mail.announcePending'] = exam.announce !== false || value.announce === true;
    set['mail.announceKind'] = 'rescheduled';
  }
  await db.collection('scheduledExams').updateOne({ _id: exam._id }, update);
  const fresh = await db.collection('scheduledExams').findOne({ _id: exam._id });
  const beforeView = auditView(exam);
  const afterView = auditView(fresh);
  const changed = Object.keys(afterView).filter((k) => JSON.stringify(beforeView[k]) !== JSON.stringify(afterView[k]));
  const audienceChanged = value.audience && JSON.stringify(exam.audience) !== JSON.stringify(fresh.audience);
  if (changed.length || value.questions || audienceChanged) {
    await recordAudit(db, req, {
      action: audienceChanged ? 'exam.audience_change' : 'exam.update',
      orgId: exam.orgId,
      target: examTarget(fresh),
      before: Object.fromEntries(changed.map((k) => [k, beforeView[k]])),
      after: { ...Object.fromEntries(changed.map((k) => [k, afterView[k]])), ...(value.questions ? { questionsReplaced: true } : {}) },
    });
  }
  if (fresh.status === 'published' && timeChanged) await runDueJobs({ budgetMs: 20_000 }).catch((err) => log.warn('reschedule mail failed', { error: err.message }));
  res.json({ exam: examSummary(fresh) });
}));

async function publish(db, exam) {
  const questions = await db.collection('questionBank').find({ paperId: exam._id }).project({ qtype: 1, correctAnswer: 1 }).toArray();
  const problems = publishProblems(exam, questions);
  if (problems.length) return { error: true, problems };
  await db.collection('scheduledExams').updateOne(
    { _id: exam._id },
    { $set: { status: 'published', publishedAt: new Date(), 'mail.announcePending': exam.announce !== false, 'mail.announceKind': 'scheduled' } },
  );
  trackLater(db, 'exam.scheduled', { orgId: exam.orgId, userId: exam.createdBy, props: { examType: exam.examType } });
  let mail = { queued: 0, sent: 0, failed: 0 };
  try {
    const s = await runDueJobs({ budgetMs: 25_000 });
    mail = { queued: s.announced, sent: s.sent, failed: s.failed };
  } catch (err) {
    log.warn('announce mail failed', { examId: String(exam._id), error: err.message });
  }
  void tickInBackground(); // keep sending a large batch after we answer
  return { exam: await db.collection('scheduledExams').findOne({ _id: exam._id }), mail };
}

adminExams.post('/:id/publish', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  if (req.exam.status === 'published') return res.json({ exam: examSummary(req.exam), mail: null });
  if (req.exam.status === 'cancelled') return res.status(409).json({ error: 'cancelled' });
  const result = await publish(req.db, req.exam);
  if (result.error) return res.status(400).json({ error: 'not_ready', detail: result.problems.join(' '), problems: result.problems });
  await recordAudit(req.db, req, { action: 'exam.publish', orgId: req.exam.orgId, target: examTarget(req.exam) });
  res.json({ exam: examSummary(result.exam), mail: result.mail });
}));

// Back to draft: hidden from candidates again (only before anyone started).
adminExams.post('/:id/unpublish', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const started = await req.db.collection('examSessions').countDocuments({ scheduledExamId: req.exam._id });
  if (started) return res.status(409).json({ error: 'locked', detail: 'Candidates have already started this exam.' });
  await req.db.collection('scheduledExams').updateOne({ _id: req.exam._id }, { $set: { status: 'draft', 'mail.announcePending': false } });
  await recordAudit(req.db, req, { action: 'exam.unpublish', orgId: req.exam.orgId, target: examTarget(req.exam), before: { status: req.exam.status }, after: { status: 'draft' } });
  res.json({ ok: true });
}));

adminExams.post('/:id/cancel', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  if (exam.status === 'cancelled') return res.json({ ok: true });
  await db.collection('scheduledExams').updateOne({ _id: exam._id }, { $set: { status: 'cancelled', cancelledAt: new Date(), 'mail.announcePending': false } });
  let notified = 0;
  // only people who were told about it hear that it is off
  if (exam.status === 'published' && req.body?.notify !== false && examEnd(exam) > new Date()) {
    notified = await enqueueExamMail(db, exam, 'cancelled', await recipientsFor(db, exam, 'assigned'), { version: exam.scheduleVersion });
    await drainOutbox(db, { budgetMs: 20_000, examId: exam._id });
    void tickInBackground();
  }
  await recordAudit(db, req, { action: 'exam.cancel', orgId: exam.orgId, target: examTarget(exam), before: { status: exam.status }, after: { status: 'cancelled', notified } });
  res.json({ ok: true, notified });
}));

adminExams.delete('/:id', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  const started = await db.collection('examSessions').countDocuments({ scheduledExamId: exam._id });
  if (started) return res.status(409).json({ error: 'locked', detail: 'This exam has attempts on record. Cancel it instead, so the results are kept.' });
  await Promise.all([
    db.collection('questionBank').deleteMany({ paperId: exam._id }),
    db.collection('mailOutbox').deleteMany({ examId: exam._id }),
    db.collection('scheduledExams').deleteOne({ _id: exam._id }),
  ]);
  await recordAudit(db, req, { action: 'exam.delete', orgId: exam.orgId, target: examTarget(exam), before: auditView(exam) });
  res.json({ ok: true });
}));

// Mail now: the schedule notice or a reminder, to the assigned candidates, everyone, or a chosen list.
adminExams.post('/:id/send', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  if (exam.status !== 'published') return res.status(409).json({ error: 'not_published', detail: 'Publish the exam before mailing candidates.' });
  if (examEnd(exam) <= new Date()) return res.status(409).json({ error: 'ended', detail: 'This exam is over.' });
  const kind = req.body?.kind === 'reminder' ? 'reminder' : 'scheduled';
  const mode = ['assigned', 'all', 'custom'].includes(req.body?.recipients) ? req.body.recipients : 'assigned';
  const list = await recipientsFor(db, exam, mode, { userIds: req.body?.userIds ?? [], extraEmails: emailList(req.body?.extraEmails) });
  if (!list.length) return res.status(400).json({ error: 'no_recipients', detail: 'Nobody matches that recipient choice.' });
  const minutesLeft = (new Date(exam.startAt).getTime() - Date.now()) / 60_000;
  const queued = await enqueueExamMail(db, exam, kind, list, { version: `manual-${Date.now()}`, minutesLeft: minutesLeft > 0 ? minutesLeft : 1 });
  const { sent, failed } = await drainOutbox(db, { budgetMs: 25_000, examId: exam._id });
  void tickInBackground();
  await recordAudit(db, req, { action: 'exam.mail_send', orgId: exam.orgId, target: examTarget(exam), after: { kind, recipients: mode, queued } });
  res.json({ queued, sent, failed, configured: mailConfig().configured });
}));

// Accommodations: extra time, break time or approved assistive technology for one candidate in this exam.
adminExams.get('/:id/accommodations', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const rows = await req.db.collection('accommodations').find({ examId: req.exam._id }).toArray();
  res.json({ accommodations: rows.map(accommodationDto) });
}));

adminExams.put('/:id/accommodations/:userId', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  const userId = oid(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'invalid_id' });
  const { value, error } = readAccommodation(req.body);
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  const candidate = await db.collection('users').findOne({ _id: userId, role: 'candidate', ...studentScope(req) }, { projection: { orgId: 1, email: 1 } });
  if (!candidate || !isAssigned(exam, userId, candidate.orgId ?? null)) return res.status(404).json({ error: 'not_found', detail: 'That candidate is not assigned to this exam.' });
  const session = await db.collection('examSessions').findOne({ scheduledExamId: exam._id, userId });
  if (session && (DONE.includes(session.status) || session.finalizing)) return res.status(409).json({ error: 'locked', detail: 'This candidate has already submitted the exam.' });
  const before = await db.collection('accommodations').findOne({ examId: exam._id, userId });
  const now = new Date();
  await db.collection('accommodations').updateOne(
    { examId: exam._id, userId },
    { $set: { ...value, orgId: exam.orgId ?? null, updatedAt: now, updatedBy: oid(req.userId) }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
  const saved = await db.collection('accommodations').findOne({ examId: exam._id, userId });
  // an attempt already under way gets its new end time at once
  if (session) await db.collection('examSessions').updateOne({ _id: session._id }, { $set: { deadlineAt: personalDeadline(exam, saved) } });
  await refreshKeyReveal(db, exam);
  await recordAudit(db, req, {
    action: 'accommodation.set',
    orgId: exam.orgId,
    target: { type: 'candidate', id: userId, label: `${candidate.email ?? ''} · ${exam.title}` },
    before: before ? { extraMinutes: before.extraMinutes, breakMinutes: before.breakMinutes, assistiveTech: before.assistiveTech } : null,
    after: { extraMinutes: value.extraMinutes, breakMinutes: value.breakMinutes, assistiveTech: value.assistiveTech },
  });
  res.json({ accommodation: accommodationDto(saved) });
}));

adminExams.delete('/:id/accommodations/:userId', asyncHandler(loadExam), asyncHandler(async (req, res) => {
  const { db, exam } = req;
  const userId = oid(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'invalid_id' });
  const gone = await db.collection('accommodations').findOneAndDelete({ examId: exam._id, userId });
  const removed = gone?.value !== undefined ? gone.value : gone;
  if (!removed?._id) return res.status(404).json({ error: 'not_found' });
  const session = await db.collection('examSessions').findOne({ scheduledExamId: exam._id, userId });
  if (session && !DONE.includes(session.status) && !session.finalizing) await db.collection('examSessions').updateOne({ _id: session._id }, { $set: { deadlineAt: examEnd(exam) } });
  await refreshKeyReveal(db, exam);
  await recordAudit(db, req, {
    action: 'accommodation.remove',
    orgId: exam.orgId,
    target: { type: 'candidate', id: userId, label: exam.title },
    before: { extraMinutes: removed.extraMinutes, breakMinutes: removed.breakMinutes, assistiveTech: removed.assistiveTech },
  });
  res.json({ ok: true });
}));

// =========================================================================== admin: mail agent

export const adminMail = express.Router();
adminMail.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

// an institution's recruiter sees only mail for its own exams
async function mailScope(db, req) {
  if (!req.orgId) return {};
  const ids = (await db.collection('scheduledExams').find(examScope(req)).project({ _id: 1 }).toArray()).map((e) => e._id);
  return { examId: { $in: ids } };
}

adminMail.get('/status', asyncHandler(async (req, res) => {
  void tickInBackground();
  const db = await getDb();
  const since = new Date(Date.now() - 7 * 24 * 3600_000);
  const scope = await mailScope(db, req);
  const [agg, recent, upcoming] = await Promise.all([
    db.collection('mailOutbox').aggregate([{ $match: { createdAt: { $gte: since }, ...scope } }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray(),
    db.collection('mailOutbox').find(scope).project({ to: 1, kind: 1, status: 1, error: 1, subject: 1, createdAt: 1, sentAt: 1, examId: 1 }).sort({ createdAt: -1 }).limit(60).toArray(),
    db.collection('scheduledExams').find({ status: 'published', startAt: { $gt: new Date() }, 'reminder.enabled': true, ...examScope(req) }).project({ title: 1, startAt: 1, reminder: 1, mail: 1, scheduleVersion: 1 }).sort({ startAt: 1 }).limit(10).toArray(),
  ]);
  const cfg = mailConfig();
  const lock = await db.collection('schedulerLocks').findOne({ _id: 'tick' });
  res.json({
    provider: cfg.provider,
    configured: cfg.configured,
    from: cfg.from ? cfg.from.replace(/<?([^<>\s@]{2})[^<>\s@]*@/, '<$1…@') : null,
    counts: Object.fromEntries(agg.map((a) => [a._id, a.n])),
    recent: recent.map((m) => ({ id: String(m._id), to: m.to, kind: m.kind, status: m.status, error: m.error, subject: m.subject, createdAt: m.createdAt, sentAt: m.sentAt, examId: m.examId ? String(m.examId) : null })),
    upcomingReminders: upcoming.map((e) => ({
      examId: String(e._id),
      title: e.title,
      startAt: e.startAt,
      remindAt: new Date(new Date(e.startAt).getTime() - (e.reminder?.minutesBefore ?? 30) * 60_000),
      queued: e.mail?.reminderVersion === e.scheduleVersion,
    })),
    lastTickAt: lock?.until ? new Date(new Date(lock.until).getTime() - 30_000) : null,
  });
}));

adminMail.post('/test', asyncHandler(async (req, res) => {
  const to = String(req.body?.to ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(to)) return res.status(400).json({ error: 'invalid_input', detail: 'Enter a valid email address.' });
  if (!mailConfig().configured) return res.status(409).json({ error: 'not_configured', detail: 'Mail is not configured on the server yet.' });
  const db = await getDb();
  const origin = String(req.headers.origin || '');
  const m = testEmail(origin.startsWith('http') ? origin : null);
  const id = await enqueueRaw(db, { to, ...m });
  await drainOutbox(db, { budgetMs: 20_000 });
  const doc = await db.collection('mailOutbox').findOne({ _id: id }, { projection: { status: 1, error: 1 } });
  res.json({ status: doc?.status ?? 'queued', error: doc?.error ?? null });
}));

// "Run the mail agent now": announcements, due reminders, retries, overdue sessions.
adminMail.post('/run', asyncHandler(async (_req, res) => {
  res.json({ summary: await runDueJobs({ budgetMs: 25_000 }) });
}));

// Retry everything that failed (e.g. after fixing the SMTP password).
adminMail.post('/retry', asyncHandler(async (req, res) => {
  if (!mailConfig().configured) return res.status(409).json({ error: 'not_configured', detail: 'Mail is not configured on the server yet.' });
  const db = await getDb();
  const r = await db.collection('mailOutbox').updateMany(
    { status: { $in: ['failed', 'not_configured'] }, createdAt: { $gte: new Date(Date.now() - 3 * 24 * 3600_000) }, ...(await mailScope(db, req)) },
    { $set: { status: 'queued', attempts: 0, nextAttemptAt: new Date(), error: null } },
  );
  const drained = await drainOutbox(db, { budgetMs: 25_000 });
  res.json({ requeued: r.modifiedCount, ...drained });
}));

// =========================================================================== candidate

export const candidateExams = express.Router();
candidateExams.use(requireAuth);

candidateExams.get('/mine', asyncHandler(async (req, res) => {
  void tickInBackground();
  const db = await getDb();
  const me = oid(req.userId);
  const myOrg = (await db.collection('users').findOne({ _id: me }, { projection: { orgId: 1 } }))?.orgId ?? null;
  const exams = await db.collection('scheduledExams')
    .find({
      status: 'published',
      orgId: myOrg ? { $in: [null, myOrg] } : null,
      $or: [{ 'audience.mode': 'all' }, { 'audience.userIds': me }],
      startAt: { $gt: new Date(Date.now() - 14 * 24 * 3600_000) },
    })
    .project({ title: 1, examType: 1, startAt: 1, durationMin: 1, timezone: 1, notes: 1, questionCount: 1, totalPoints: 1, lateEntryMin: 1, status: 1, audience: 1, orgId: 1 })
    .sort({ startAt: 1 })
    .toArray();
  const mine = exams.filter((e) => isAssigned(e, me, myOrg));
  const sessions = mine.length
    ? await db.collection('examSessions').find({ userId: me, scheduledExamId: { $in: mine.map((e) => e._id) } }).project({ scheduledExamId: 1, status: 1, scheduledPct: 1, scheduledScore: 1, scheduledMax: 1, endedAt: 1 }).toArray()
    : [];
  const sBy = new Map(sessions.map((s) => [String(s.scheduledExamId), s]));
  const accommodations = mine.length ? await db.collection('accommodations').find({ userId: me, examId: { $in: mine.map((e) => e._id) } }).toArray() : [];
  const aBy = new Map(accommodations.map((a) => [String(a.examId), a]));
  res.json({
    serverNow: new Date(),
    exams: mine.map((e) => {
      const s = sBy.get(String(e._id));
      const accommodation = aBy.get(String(e._id));
      const phase = examPhase(e);
      const lateCutoff = e.lateEntryMin ? new Date(new Date(e.startAt).getTime() + e.lateEntryMin * 60_000) : null;
      return {
        id: String(e._id),
        title: e.title,
        examType: e.examType,
        examTypeLabel: EXAM_TYPES[e.examType] ?? e.examType,
        startAt: e.startAt,
        endAt: examEnd(e),
        durationMin: e.durationMin,
        notes: e.notes ?? '',
        questionCount: e.questionCount,
        totalPoints: e.totalPoints,
        phase,
        joinBy: lateCutoff,
        // with an accommodation, this candidate's own end time and what applies to them
        myEndAt: accommodation ? personalDeadline(e, accommodation) : examEnd(e),
        accommodation: accommodation ? { extraMinutes: accommodation.extraMinutes ?? 0, breakMinutes: accommodation.breakMinutes ?? 0, assistiveTech: Boolean(accommodation.assistiveTech), note: accommodation.note ?? '' } : null,
        attempt: s ? { sessionId: String(s._id), status: s.status, pct: s.scheduledPct ?? null, score: s.scheduledScore ?? null, maxScore: s.scheduledMax ?? null, endedAt: s.endedAt ?? null } : null,
      };
    }),
  });
}));

// Calendar file for one assigned exam. Generated on every download, so it carries the latest time,
// and a cancelled exam comes back marked cancelled under the same UID. The link inside is the plain portal URL.
candidateExams.get('/:id/calendar.ics', asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const me = oid(req.userId);
  const exam = await db.collection('scheduledExams').findOne({ _id: id, status: { $in: ['published', 'cancelled'] } });
  const myOrg = (await db.collection('users').findOne({ _id: me }, { projection: { orgId: 1 } }))?.orgId ?? null;
  if (!exam || !isAssigned(exam, me, myOrg)) return res.status(404).json({ error: 'not_found', detail: 'This exam is not assigned to you.' });
  res.set({
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safeFileBase(exam.title)}.ics"`,
    'Cache-Control': 'no-store',
  });
  res.send(examCalendar(exam, portalUrl(exam)));
}));

// Start (or rejoin) the exam. Opens only inside its window, once per candidate.
candidateExams.post('/:id/start', asyncHandler(async (req, res) => {
  if (req.role !== 'candidate') return res.status(403).json({ error: 'forbidden', detail: 'Only candidates can take exams.' });
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const me = oid(req.userId);
  const exam = await db.collection('scheduledExams').findOne({ _id: id, status: 'published' });
  const myOrg = (await db.collection('users').findOne({ _id: me }, { projection: { orgId: 1 } }))?.orgId ?? null;
  if (!exam || !isAssigned(exam, me, myOrg)) return res.status(404).json({ error: 'not_found', detail: 'This exam is not assigned to you.' });
  const now = Date.now();
  const start = new Date(exam.startAt).getTime();
  // with an accommodation, this candidate's window closes later
  const accommodation = await db.collection('accommodations').findOne({ examId: exam._id, userId: me });
  const end = personalDeadline(exam, accommodation).getTime();
  if (now < start) return res.status(409).json({ error: 'not_open', detail: 'This exam has not started yet.', startAt: exam.startAt });
  if (now >= end) return res.status(409).json({ error: 'closed', detail: 'This exam has ended.' });

  const sessionsCol = db.collection('examSessions');
  const existing = await sessionsCol.findOne({ userId: me, scheduledExamId: exam._id });
  if (existing) {
    if (DONE.includes(existing.status) || existing.finalizing) return res.status(409).json({ error: 'already_submitted', detail: 'You have already submitted this exam.', sessionId: String(existing._id) });
    // an attempt that never cleared the face gate goes back to it, so leaving and rejoining cannot skip it
    const status = rejoinStatus(existing, scheduledFaceGateOn());
    if (existing.status !== status) await sessionsCol.updateOne({ _id: existing._id, status: existing.status }, { $set: { status, rejoinedAt: new Date() }, $inc: { rejoins: 1 } });
    examSessions.inc({ section: 'scheduled', event: 'resumed' });
    return res.json({ sessionId: String(existing._id), resumed: true, status });
  }
  if (exam.lateEntryMin && now > start + exam.lateEntryMin * 60_000) {
    return res.status(409).json({ error: 'entry_closed', detail: `Entry closed ${exam.lateEntryMin} minutes after the start.` });
  }
  const questionIds = [...(exam.questionIds ?? [])];
  if (exam.shuffle) {
    for (let i = questionIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [questionIds[i], questionIds[j]] = [questionIds[j], questionIds[i]];
    }
  }
  const general = await cached('company', 'general', 60_000, () => db.collection('companies').findOne({ slug: 'general', isActive: true }));
  const startedAt = new Date();
  const gateOn = scheduledFaceGateOn();
  // upsert on (candidate, exam): a double click can never open two attempts
  const sessionId = new ObjectId(createHash('sha256').update(`${me}:${exam._id}`).digest().subarray(0, 12));
  const result = await sessionsCol.findOneAndUpdate(
    // Deterministic _id makes simultaneous first starts converge on one session.
    { _id: sessionId },
    {
      $setOnInsert: {
        userId: me,
        scheduledExamId: exam._id,
        companyId: general?._id ?? null,
        status: gateOn ? GATE_PENDING : 'in_progress',
        currentRound: 'scheduled',
        section: 'scheduled',
        examTitle: exam.title,
        questionIds,
        questionRound: 'scheduled',
        deadlineAt: personalDeadline(exam, accommodation),
        keyRevealAt: exam.keyRevealAt ?? examEnd(exam),
        faceGateAttempts: 0,
        faceGatePassedAt: null,
        startedAt,
        endedAt: null,
        integrityScore: 100,
        overallPct: null,
        createdAt: startedAt,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  const doc = result?.value !== undefined ? result.value : result;
  trackLater(db, 'exam.started', { orgId: exam.orgId, userId: me, dedupe: String(doc._id) });
  examSessions.inc({ section: 'scheduled', event: 'started' });
  if (exam.orgId) {
    await emitEvent(db, exam.orgId, 'candidate.status_changed', { examId: String(exam._id), examTitle: exam.title, candidateId: String(me), sessionId: String(doc._id), status: 'started', startedAt: doc.startedAt }, `candidate.status_changed:${doc._id}:started`);
  }
  res.status(201).json({ sessionId: String(doc._id), resumed: false, status: doc.status });
}));

// =========================================================================== drafts from integrations

/**
 * Validates a draft exam exactly as the console does. Returns { value, error, problems } where `problems` are the
 * reasons it could not be published yet (a draft may still be saved with them).
 */
export function checkDraft(input) {
  const { value, error } = readExamInput({ announce: false, reminder: { enabled: false }, audience: { mode: 'all' }, ...input });
  if (error) return { error };
  if (!value.questions?.length) return { error: 'The exam needs at least one question.' };
  const questions = value.questions.map((q) => ({ qtype: q.type === 'mcq' ? 'mcq' : 'behavioral', correctAnswer: q.answer || null }));
  return { value, problems: publishProblems(value, questions) };
}

/** Saves an unpublished draft for an organization. Nothing is published and nobody is emailed. */
export async function createDraftExam(db, { orgId, createdBy, value, source }) {
  const _id = new ObjectId();
  const { ids, totalPoints } = await storeQuestions(db, _id, value.questions);
  const now = new Date();
  const exam = {
    _id, title: value.title, examType: value.examType, startAt: value.startAt, durationMin: value.durationMin, timezone: value.timezone, notes: value.notes,
    shuffle: value.shuffle, lateEntryMin: value.lateEntryMin, audience: value.audience, reminder: value.reminder, announce: value.announce,
    questionIds: ids, questionCount: ids.length, totalPoints, source: source ?? null, status: 'draft', scheduleVersion: 1, mail: {}, portalUrl: null,
    orgId: orgId ? oid(orgId) : null, createdBy: oid(createdBy), createdAt: now, updatedAt: now,
  };
  await db.collection('scheduledExams').insertOne(exam);
  return exam;
}
