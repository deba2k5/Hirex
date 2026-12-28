// Placement cell dashboard: import a student roster (CSV with branch, batch and CGPA), then filter students and
// compare departments by their Hirex results. Recruiters see their own institution only; the platform admin's
// roster is its own (orgId null) and covers every student outside the demo workspace.
import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { examScope, oid, recruiterScope, studentScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { cleanNote, countingFlags } from '../lib/flags.js';
import { evaluateDrive, readDrive } from '../lib/drives.js';
import { cohortAverages, level, MIN_COHORT, studentReport, topicTotals } from '../lib/skillGap.js';
import { buildStudents, departmentSummary, filterStudents, FINISHED, parseRoster, SECTIONS } from '../lib/placement.js';

export const placementRoutes = express.Router();
placementRoutes.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

const rosterOrg = (req) => (req.orgId ? oid(req.orgId) : null);
let indexed = false;
async function roster(db) {
  const c = db.collection('placementRoster');
  if (!indexed) { await c.createIndex({ orgId: 1, email: 1 }, { unique: true }).catch(() => {}); indexed = true; }
  return c;
}

/** Everything the dashboard needs for this recruiter's students, before filters. */
export async function loadStudents(db, req) {
  const rows = await (await roster(db)).find({ orgId: rosterOrg(req) }).toArray();
  const users = await db.collection('users').find({ role: 'candidate', ...studentScope(req) })
    .project({ email: 1, displayName: 1, department: 1, enrollmentNo: 1 }).toArray();
  const sessions = users.length ? await db.collection('examSessions').find({ userId: { $in: users.map((u) => u._id) } })
    .project({ userId: 1, section: 1, status: 1, startedAt: 1, endedAt: 1, createdAt: 1, overallPct: 1, ...Object.fromEntries(Object.values(SECTIONS).map((f) => [f, 1])) })
    .toArray() : [];
  const finishedIds = sessions.filter((s) => FINISHED.includes(s.status)).map((s) => s._id);
  const flags = finishedIds.length ? await db.collection('violations').aggregate([
    { $match: countingFlags({ sessionId: { $in: finishedIds } }) },
    { $group: { _id: '$sessionId', n: { $sum: 1 } } },
  ]).toArray() : [];
  return buildStudents({ roster: rows, users, sessions, flagsBySession: new Map(flags.map((f) => [String(f._id), f.n])) });
}

placementRoutes.get('/dashboard', asyncHandler(async (req, res) => {
  const db = await getDb();
  const all = await loadStudents(db, req);
  const students = filterStudents(all, req.query);
  const sort = ['average', 'cgpa', 'name', 'flags'].includes(req.query.sort) ? req.query.sort : 'average';
  students.sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name)
    : (b[sort] ?? -1) - (a[sort] ?? -1) || a.name.localeCompare(b.name)));
  const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort();
  res.json({
    total: all.length,
    matched: students.length,
    students,
    ...departmentSummary(students),
    options: { branches: uniq(all.map((s) => s.branch)), batches: uniq(all.map((s) => s.batch)), sections: Object.keys(SECTIONS) },
  });
}));

// Dry run by default: returns what would change. Send { csv, apply: true } to save it.
placementRoutes.post('/import', asyncHandler(async (req, res) => {
  const { rows, errors, columns } = parseRoster(req.body?.csv);
  if (!rows.length) return res.status(400).json({ error: 'invalid_csv', detail: errors[0]?.message ?? 'No students found in the file.', errors: errors.slice(0, 50), columns });
  const db = await getDb();
  const coll = await roster(db);
  const orgId = rosterOrg(req);
  const existing = new Set((await coll.find({ orgId, email: { $in: rows.map((r) => r.email) } }).project({ email: 1 }).toArray()).map((r) => r.email));
  const accounts = new Set((await db.collection('users').find({ role: 'candidate', email: { $in: rows.map((r) => r.email) }, ...studentScope(req) }).project({ email: 1 }).toArray()).map((u) => u.email));
  const summary = {
    rows: rows.length,
    added: rows.filter((r) => !existing.has(r.email)).length,
    updated: rows.filter((r) => existing.has(r.email)).length,
    joined: rows.filter((r) => accounts.has(r.email)).length,
    skipped: errors.length,
  };
  if (req.body?.apply !== true) return res.json({ applied: false, summary, errors: errors.slice(0, 50), columns, preview: rows.slice(0, 10) });

  const now = new Date();
  for (let i = 0; i < rows.length; i += 500) {
    await coll.bulkWrite(rows.slice(i, i + 500).map((r) => {
      // a blank cell keeps what is already on file
      const set = { updatedAt: now };
      for (const f of ['name', 'enrollmentNo', 'branch', 'batch']) if (r[f]) set[f] = r[f];
      if (r.cgpa !== null) set.cgpa = r.cgpa;
      return { updateOne: { filter: { orgId, email: r.email }, update: { $set: set, $setOnInsert: { orgId, email: r.email, createdAt: now } }, upsert: true } };
    }), { ordered: false });
  }
  await recordAudit(db, req, { action: 'placement.import', target: { type: 'roster', id: orgId, label: `${rows.length} students` }, after: summary });
  res.json({ applied: true, summary, errors: errors.slice(0, 50), columns });
}));

placementRoutes.delete('/roster/:id', asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const gone = await (await roster(db)).findOneAndDelete({ _id: id, orgId: rosterOrg(req) });
  const doc = gone?.value !== undefined ? gone.value : gone;
  if (!doc?._id) return res.status(404).json({ error: 'not_found' });
  await recordAudit(db, req, { action: 'placement.remove', target: { type: 'roster', id, label: doc.email } });
  res.json({ ok: true });
}));

// ---- Company drives ------------------------------------------------------------------------------------------
const drives = async (db) => db.collection('placementDrives');
const FINISHED_STATUSES = FINISHED;

const stageLabel = (st, titles) => (st.kind === 'exam' ? titles.get(String(st.examId)) ?? 'Deleted exam' : `Practice · ${st.section.replace('_', ' ')}`);
function driveDto(d, titles, counts) {
  return {
    id: String(d._id),
    company: d.company,
    role: d.role,
    ctc: d.ctc ?? '',
    location: d.location ?? '',
    notes: d.notes ?? '',
    deadline: d.deadline ?? null,
    eligibility: d.eligibility,
    stages: d.stages.map((st) => ({ kind: st.kind, examId: st.examId ? String(st.examId) : undefined, section: st.section, cutoff: st.cutoff, label: stageLabel(st, titles) })),
    status: d.status,
    published: d.published ? { at: d.published.at, count: d.published.emails.length } : null,
    createdAt: d.createdAt,
    counts: counts ?? null,
  };
}

/** Titles of this recruiter's scheduled exams named by these stages. */
async function examTitles(db, req, stageLists) {
  const ids = [...new Set(stageLists.flat().filter((s) => s.kind === 'exam').map((s) => String(s.examId)))].map((x) => oid(x));
  if (!ids.length) return new Map();
  const rows = await db.collection('scheduledExams').find({ _id: { $in: ids }, ...examScope(req) }).project({ title: 1 }).toArray();
  return new Map(rows.map((r) => [String(r._id), r.title]));
}

/** Best finished percentage per exam and student, for these stages. */
async function examScoresFor(db, stages) {
  const ids = stages.filter((s) => s.kind === 'exam').map((s) => s.examId);
  if (!ids.length) return new Map();
  const rows = await db.collection('examSessions').aggregate([
    { $match: { scheduledExamId: { $in: ids }, status: { $in: FINISHED_STATUSES }, scheduledPct: { $type: 'number' } } },
    { $group: { _id: { e: '$scheduledExamId', u: '$userId' }, pct: { $max: '$scheduledPct' } } },
  ]).toArray();
  return new Map(rows.map((r) => [`${r._id.e}:${r._id.u}`, Math.round(r.pct * 10) / 10]));
}

async function evaluate(db, req, drive, students) {
  return evaluateDrive(drive, students ?? await loadStudents(db, req), await examScoresFor(db, drive.stages));
}

async function readOwnedDrive(req, res) {
  const id = oid(req.params.id);
  if (!id) { res.status(400).json({ error: 'invalid_id' }); return null; }
  const db = await getDb();
  const drive = await (await drives(db)).findOne({ _id: id, orgId: rosterOrg(req) });
  if (!drive) { res.status(404).json({ error: 'not_found' }); return null; }
  return { db, drive };
}

async function validStages(db, req, value) {
  const titles = await examTitles(db, req, [value.stages]);
  const missing = value.stages.find((s) => s.kind === 'exam' && !titles.has(String(s.examId)));
  return missing ? 'One of the exams is not one of your scheduled exams.' : null;
}

placementRoutes.get('/drives', asyncHandler(async (req, res) => {
  const db = await getDb();
  const list = await (await drives(db)).find({ orgId: rosterOrg(req) }).sort({ createdAt: -1 }).limit(200).toArray();
  const titles = await examTitles(db, req, list.map((d) => d.stages));
  const students = list.length ? await loadStudents(db, req) : [];
  const out = [];
  for (const d of list) out.push(driveDto(d, titles, (await evaluate(db, req, d, students)).counts));
  res.json({ drives: out, sections: Object.keys(SECTIONS) });
}));

placementRoutes.post('/drives', asyncHandler(async (req, res) => {
  const { value, error } = readDrive(req.body);
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  const db = await getDb();
  const bad = await validStages(db, req, value);
  if (bad) return res.status(400).json({ error: 'invalid_input', detail: bad });
  const doc = { ...value, orgId: rosterOrg(req), status: 'open', decisions: [], published: null, createdBy: req.userId, createdAt: new Date(), updatedAt: new Date() };
  const { insertedId } = await (await drives(db)).insertOne(doc);
  await recordAudit(db, req, { action: 'drive.create', target: { type: 'drive', id: insertedId, label: `${value.company} · ${value.role}` }, after: { stages: value.stages.length } });
  res.status(201).json({ drive: driveDto({ ...doc, _id: insertedId }, await examTitles(db, req, [value.stages])) });
}));

placementRoutes.get('/drives/:id', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  const { rows, counts } = await evaluate(db, req, drive);
  const titles = await examTitles(db, req, [drive.stages]);
  res.json({ drive: driveDto(drive, titles, counts), candidates: rows, publishedEmails: drive.published?.emails ?? [] });
}));

placementRoutes.put('/drives/:id', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  if (drive.status === 'published') return res.status(409).json({ error: 'published', detail: 'Reopen the drive to change it.' });
  const { value, error } = readDrive(req.body);
  if (error) return res.status(400).json({ error: 'invalid_input', detail: error });
  const bad = await validStages(db, req, value);
  if (bad) return res.status(400).json({ error: 'invalid_input', detail: bad });
  await (await drives(db)).updateOne({ _id: drive._id }, { $set: { ...value, updatedAt: new Date() } });
  await recordAudit(db, req, { action: 'drive.update', target: { type: 'drive', id: drive._id, label: `${value.company} · ${value.role}` } });
  res.json({ drive: driveDto({ ...drive, ...value }, await examTitles(db, req, [value.stages])) });
}));

placementRoutes.delete('/drives/:id', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  await (await drives(db)).deleteOne({ _id: drive._id });
  await recordAudit(db, req, { action: 'drive.delete', target: { type: 'drive', id: drive._id, label: `${drive.company} · ${drive.role}` } });
  res.json({ ok: true });
}));

// A recruiter's own call on one student: include, exclude, or back to automatic. Include and exclude need a reason.
placementRoutes.post('/drives/:id/decisions', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  if (drive.status === 'published') return res.status(409).json({ error: 'published', detail: 'Reopen the drive to change the shortlist.' });
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const decision = req.body?.decision ?? null;
  if (![null, 'include', 'exclude'].includes(decision)) return res.status(400).json({ error: 'invalid_input', detail: 'decision must be include, exclude or null.' });
  const { rows } = await evaluate(db, req, drive);
  const row = rows.find((r) => r.email === email);
  if (!row) return res.status(404).json({ error: 'not_eligible', detail: 'That student is not eligible for this drive.' });
  if (decision === 'include' && !row.joined) return res.status(400).json({ error: 'invalid_input', detail: 'This student has not joined Hirex yet.' });
  const note = cleanNote(req.body?.note, { required: decision !== null });
  if (note === null) return res.status(400).json({ error: 'invalid_input', detail: 'Give a reason (up to 1000 characters).' });
  const kept = (drive.decisions ?? []).filter((d) => d.email !== email);
  const decisions = decision ? [...kept, { email, decision, note, by: req.userId, at: new Date() }] : kept;
  await (await drives(db)).updateOne({ _id: drive._id }, { $set: { decisions, updatedAt: new Date() } });
  await recordAudit(db, req, { action: decision ? `drive.${decision}` : 'drive.decision_clear', target: { type: 'drive', id: drive._id, label: `${drive.company} · ${email}` }, before: { status: row.status }, note: note || undefined });
  const after = await evaluate(db, req, { ...drive, decisions });
  res.json({ candidate: after.rows.find((r) => r.email === email), counts: after.counts });
}));

// Freezes the shortlist as it stands. Reopening keeps the last published list on record until the next publish.
placementRoutes.post('/drives/:id/publish', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  if (drive.status === 'published') return res.status(409).json({ error: 'published', detail: 'This shortlist is already published.' });
  const { rows, counts } = await evaluate(db, req, drive);
  const emails = rows.filter((r) => r.status === 'shortlisted').map((r) => r.email);
  if (!emails.length) return res.status(400).json({ error: 'empty_shortlist', detail: 'Nobody is shortlisted yet.' });
  const published = { at: new Date(), by: req.userId, emails, pending: counts.pending };
  await (await drives(db)).updateOne({ _id: drive._id }, { $set: { status: 'published', published, updatedAt: new Date() } });
  await recordAudit(db, req, { action: 'drive.publish', target: { type: 'drive', id: drive._id, label: `${drive.company} · ${drive.role}` }, after: { shortlisted: emails.length, pending: counts.pending } });
  res.json({ published: { at: published.at, count: emails.length } });
}));

placementRoutes.post('/drives/:id/reopen', asyncHandler(async (req, res) => {
  const got = await readOwnedDrive(req, res);
  if (!got) return;
  const { db, drive } = got;
  if (drive.status !== 'published') return res.status(409).json({ error: 'not_published' });
  await (await drives(db)).updateOne({ _id: drive._id }, { $set: { status: 'open', updatedAt: new Date() } });
  await recordAudit(db, req, { action: 'drive.reopen', target: { type: 'drive', id: drive._id, label: `${drive.company} · ${drive.role}` } });
  res.json({ ok: true });
}));

// ---- Skill gaps ----------------------------------------------------------------------------------------------
/** A student's skill-gap report against their department (or, when it is too small, their institution). */
export async function skillGapFor(db, userId, orgId) {
  const uid = String(userId);
  let cohortIds = [];
  let label = null;
  if (orgId) {
    const students = (await loadStudents(db, { orgId: String(orgId) })).filter((s) => s.id && s.attempts > 0);
    const me = students.find((s) => s.id === uid);
    const others = students.filter((s) => s.id !== uid);
    const sameBranch = me?.branch ? others.filter((s) => s.branch === me.branch) : [];
    if (sameBranch.length >= MIN_COHORT) { cohortIds = sameBranch.map((s) => s.id); label = `${me.branch} students at your institution`; }
    else if (others.length >= MIN_COHORT) { cohortIds = others.map((s) => s.id); label = 'Students at your institution'; }
  }
  const { totals, sessions } = await topicTotals(db, [uid, ...cohortIds].map((x) => oid(x)));
  const cohort = cohortIds.length ? cohortAverages(totals, cohortIds) : null;
  return studentReport(totals.get(uid), cohort, { cohortLabel: cohort?.size ? label : null, sessions: sessions.get(uid) ?? 0 });
}

placementRoutes.get('/students/:id/skill-gap', asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const user = await db.collection('users').findOne({ _id: id, role: 'candidate', ...studentScope(req) }, { projection: { displayName: 1, email: 1, orgId: 1 } });
  if (!user) return res.status(404).json({ error: 'not_found' });
  const report = await skillGapFor(db, id, user.orgId ?? null);
  res.json({ student: { id: String(id), name: user.displayName ?? '', email: user.email }, report });
}));

// Topic averages for the filtered students, by department: where the cohort is weakest.
placementRoutes.get('/skill-gaps', asyncHandler(async (req, res) => {
  const db = await getDb();
  const students = filterStudents(await loadStudents(db, req), req.query).filter((s) => s.id && s.attempts > 0);
  const { totals } = await topicTotals(db, students.map((s) => oid(s.id)));
  const overall = cohortAverages(totals, students.map((s) => s.id));
  const branches = [...new Set(students.map((s) => s.branch || 'Unassigned'))].sort();
  const byBranch = new Map(branches.map((b) => [b, cohortAverages(totals, students.filter((s) => (s.branch || 'Unassigned') === b).map((s) => s.id))]));
  const topics = [...overall.entries()].map(([key, o]) => ({
    key,
    section: o.section,
    topic: o.topic,
    overall: { pct: o.pct, students: o.students },
    departments: Object.fromEntries(branches.map((b) => [b, byBranch.get(b).get(key) ?? null]).filter(([, v]) => v).map(([b, v]) => [b, { pct: v.pct, students: v.students }])),
    level: level(o.pct),
  })).sort((a, b) => a.overall.pct - b.overall.pct);
  res.json({ topics, departments: branches, students: students.length, minCohort: MIN_COHORT });
}));
