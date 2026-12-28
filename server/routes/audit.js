// The audit trail, read-only: GET /api/admin/audit (paged) and GET /api/admin/audit/export.csv.
// An institution's recruiter sees only their organization's events; the platform admin sees all (?orgId= narrows).
// There is deliberately no route that changes or deletes an event.
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { recruiterScope } from '../lib/orgs.js';
import { auditDto, auditScope, ensureAuditIndexes } from '../lib/audit.js';
import { toCsv } from '../lib/csv.js';

export const AUDIT_EXPORT_LIMIT = 10_000;
export const adminAudit = express.Router();
// an expired institution can still read its own history
adminAudit.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb, { allowExpired: true }));

adminAudit.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  await ensureAuditIndexes(db);
  const filter = auditScope(req, req.query);
  const before = req.query.before && ObjectId.isValid(String(req.query.before)) ? new ObjectId(String(req.query.before)) : null;
  if (before) filter._id = { $lt: before };
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const rows = await db.collection('auditEvents').find(filter).sort({ _id: -1 }).limit(limit + 1).toArray();
  const page = rows.slice(0, limit);
  res.json({ events: page.map(auditDto), nextBefore: rows.length > limit ? String(page[page.length - 1]._id) : null });
}));

adminAudit.get('/export.csv', asyncHandler(async (req, res) => {
  const db = await getDb();
  const rows = await db.collection('auditEvents').find(auditScope(req, req.query)).sort({ _id: -1 }).limit(AUDIT_EXPORT_LIMIT + 1).toArray();
  if (rows.length > AUDIT_EXPORT_LIMIT) {
    return res.status(413).json({ error: 'too_many_rows', detail: `An export holds at most ${AUDIT_EXPORT_LIMIT} events. Narrow it by date or action.` });
  }
  const events = rows.map(auditDto);
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="hirex-audit-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 13)}Z.csv"`,
    'Cache-Control': 'no-store',
  });
  res.send(toCsv([
    ['Time (UTC)', 'Action', 'Actor', 'Actor role', 'Target type', 'Target id', 'Target', 'Before', 'After', 'Note', 'Request id', 'Organization id'],
    ...events.map((e) => [e.at, e.action, e.actor.label ?? e.actor.id, e.actor.role, e.target?.type, e.target?.id, e.target?.label,
      e.before ? JSON.stringify(e.before) : '', e.after ? JSON.stringify(e.after) : '', e.note, e.requestId, e.orgId]),
  ]));
}));
