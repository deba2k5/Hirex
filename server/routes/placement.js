// Placement cell dashboard: import a student roster (CSV with branch, batch and CGPA), then filter students and
// compare departments by their Hirex results. Recruiters see their own institution only; the platform admin's
// roster is its own (orgId null) and covers every student outside the demo workspace.
import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { oid, recruiterScope, studentScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { countingFlags } from '../lib/flags.js';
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
