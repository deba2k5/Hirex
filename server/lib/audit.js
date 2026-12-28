// Append-only audit trail of recruiter and exam actions, one organization at a time.
// recordAudit runs after an action has succeeded. Nothing in the API updates or deletes an audit event:
// the only routes on `auditEvents` read and export. See docs/AUDIT.md.
import { ObjectId } from 'mongodb';
import { log } from './logger.js';

const PLATFORM_ADMIN_ID = '000000000000000000000001';

/** Keys that never go into an audit summary, at any depth. */
const SENSITIVE = /pass(word)?|secret|token|hash|key|answer|correct|response|embedding|descriptor|face|snapshot|recording|media|base64|transcript|questions|prompt|cv|otp|code$/i;
// "code" is sensitive as a suffix (joinCode, institutionCode, submitted code), but these exact keys are useful
const ALLOWED = new Set(['score', 'scoreBefore', 'scoreAfter', 'status', 'mode', 'title', 'reason', 'decision']);
// counts and settings whose names look sensitive: kept only while they hold a number (or nothing)
const NUMERIC_ONLY = new Set(['recordings', 'snapshots', 'faces', 'recordingsDays', 'snapshotsDays', 'faceDays']);

/** A bounded, secret-free copy of an action's before/after details. */
export function safeSummary(value, depth = 0) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof ObjectId) return String(value);
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 3) return '[…]';
  if (Array.isArray(value)) {
    const items = value.slice(0, 50).map((v) => safeSummary(v, depth + 1));
    return value.length > 50 ? [...items, `…${value.length - 50} more`] : items;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (NUMERIC_ONLY.has(k)) {
        if (typeof v === 'number' || v === null) out[k] = v;
        continue;
      }
      if (!ALLOWED.has(k) && SENSITIVE.test(k)) continue;
      out[k] = safeSummary(v, depth + 1);
    }
    return out;
  }
  return null;
}

let indexed = null;
export function ensureAuditIndexes(db) {
  indexed ??= Promise.all([
    db.collection('auditEvents').createIndex({ orgId: 1, at: -1 }),
    db.collection('auditEvents').createIndex({ orgId: 1, action: 1, at: -1 }),
    db.collection('auditEvents').createIndex({ 'target.id': 1, at: -1 }),
  ]).catch((err) => { indexed = null; log.warn('audit index', { err: err.message }); });
  return indexed;
}

const oid = (v) => (v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);

/**
 * Records one action. Call it only after the action succeeded.
 * @param {import('mongodb').Db} db
 * @param {{ userId?: string, role?: string, orgId?: string|null, id?: string }} req  the authenticated request
 * @param {{ action: string, target: { type: string, id?: unknown, label?: string }, orgId?: unknown, before?: object, after?: object, note?: string }} event
 */
export async function recordAudit(db, req, { action, target, orgId, before, after, note }) {
  try {
    await ensureAuditIndexes(db);
    const actorId = oid(req.userId);
    const isPlatform = String(req.userId) === PLATFORM_ADMIN_ID;
    const actor = isPlatform || !actorId ? null : await db.collection('users').findOne({ _id: actorId }, { projection: { email: 1, displayName: 1 } });
    await db.collection('auditEvents').insertOne({
      orgId: oid(orgId ?? req.orgId),
      at: new Date(),
      action,
      actor: {
        id: actorId,
        role: req.role ?? null,
        label: isPlatform ? 'Platform admin' : actor?.email ?? actor?.displayName ?? null,
      },
      target: { type: target.type, id: target.id ? String(target.id) : null, label: target.label ? String(target.label).slice(0, 140) : null },
      requestId: req.id ?? null,
      before: before ? safeSummary(before) : null,
      after: after ? safeSummary(after) : null,
      note: note ? String(note).slice(0, 500) : null,
    });
  } catch (err) {
    // the action itself already succeeded; a lost audit row is logged loudly instead of failing the request
    log.error('audit write failed', { action, error: err?.message });
  }
}

/** Mongo filter for the audit events a recruiter may read: their organization's, or all for the platform admin. */
export function auditScope(req, query = {}) {
  const filter = {};
  if (req.orgId) filter.orgId = oid(req.orgId);
  else if (query.orgId) filter.orgId = query.orgId === 'platform' ? null : oid(query.orgId);
  if (typeof query.action === 'string' && query.action) filter.action = { $in: query.action.split(',').slice(0, 20) };
  if (typeof query.targetId === 'string' && query.targetId) filter['target.id'] = query.targetId.slice(0, 40);
  if (typeof query.actorId === 'string' && oid(query.actorId)) filter['actor.id'] = oid(query.actorId);
  const from = query.from ? new Date(query.from) : null;
  const to = query.to ? new Date(query.to) : null;
  if ((from && !Number.isNaN(+from)) || (to && !Number.isNaN(+to))) {
    filter.at = {};
    if (from && !Number.isNaN(+from)) filter.at.$gte = from;
    if (to && !Number.isNaN(+to)) filter.at.$lte = to;
  }
  return filter;
}

export const auditDto = (e) => ({
  id: String(e._id),
  at: e.at,
  action: e.action,
  actor: { id: e.actor?.id ? String(e.actor.id) : null, role: e.actor?.role ?? null, label: e.actor?.label ?? null },
  target: e.target,
  orgId: e.orgId ? String(e.orgId) : null,
  requestId: e.requestId ?? null,
  before: e.before ?? null,
  after: e.after ?? null,
  note: e.note ?? null,
});
