// Privacy-safe product analytics for pilot activation and retention. See docs/ANALYTICS.md.
// Events have fixed names and a few whitelisted, low-cardinality properties: never answers, free text, face data,
// recordings or emails. People appear only as a keyed hash. Each event is marked real, test or demo traffic.
// ANALYTICS=off (or an organization's opt-out) turns it off; tracking never throws and never blocks a request.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { log } from './logger.js';

export const EVENTS = {
  'org.created': [],
  'candidate.signed_up': ['via'],
  'candidate.joined_org': [],
  'exam.scheduled': ['examType'],
  'exam.started': [],
  'exam.completed': ['status'],
  'recruiter.active': [],
};
const RETENTION_DAYS = () => Math.max(30, Number(process.env.ANALYTICS_RETENTION_DAYS) || 400);
const TEST_DOMAINS = () => (process.env.ANALYTICS_TEST_DOMAINS ?? 'example.com,example.org,example.test,test.com').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
export const analyticsOn = () => process.env.ANALYTICS !== 'off';

/** A stable pseudonym for a person: an HMAC of their id, never the id or email itself. */
export const pseudonym = (userId) => (userId ? crypto.createHmac('sha256', process.env.ANALYTICS_SALT || process.env.JWT_SECRET || 'hirex').update(String(userId)).digest('hex').slice(0, 16) : null);

export function trafficOf(org, email) {
  if (org?.demo) return 'demo';
  if (org?.test) return 'test';
  const domain = String(email ?? '').toLowerCase().split('@')[1] ?? '';
  if (domain && (domain.endsWith('.invalid') || domain.endsWith('.test') || TEST_DOMAINS().includes(domain))) return 'test';
  return 'real';
}

let indexed = null;
function ensureIndexes(db) {
  indexed ??= Promise.all([
    db.collection('analyticsEvents').createIndex({ at: 1 }, { expireAfterSeconds: RETENTION_DAYS() * 86_400 }),
    db.collection('analyticsEvents').createIndex({ name: 1, orgId: 1, at: 1 }),
  ]).catch((err) => { indexed = null; throw err; });
  return indexed;
}

const orgCache = new Map();
async function orgInfo(db, orgId) {
  if (!orgId) return null;
  const key = String(orgId);
  const hit = orgCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await db.collection('organizations').findOne({ _id: new ObjectId(key) }, { projection: { demo: 1, test: 1, analyticsOptOut: 1 } });
  orgCache.set(key, { value, until: Date.now() + 60_000 });
  return value;
}
export const forgetOrg = (orgId) => orgCache.delete(String(orgId));

/**
 * Records one event. `dedupe` (e.g. a day) makes repeats within it a no-op.
 * @param {{ orgId?: unknown, userId?: unknown, email?: string, props?: object, dedupe?: string, now?: Date }} o
 */
export async function track(db, name, { orgId = null, userId = null, email = null, props = {}, dedupe = null, now = new Date() } = {}) {
  if (!analyticsOn() || !EVENTS[name]) return false;
  try {
    const org = await orgInfo(db, orgId);
    if (org?.analyticsOptOut) return false;
    await ensureIndexes(db);
    const safe = {};
    for (const k of EVENTS[name]) {
      const v = props?.[k];
      if (typeof v === 'string' && /^[a-z0-9_.-]{1,40}$/i.test(v)) safe[k] = v;
    }
    const actor = pseudonym(userId);
    const doc = { name, orgId: orgId ? new ObjectId(String(orgId)) : null, actor, traffic: trafficOf(org, email), props: safe, at: now };
    if (dedupe) doc._id = crypto.createHash('sha256').update(`${name}:${actor}:${doc.orgId}:${dedupe}`).digest('hex');
    await db.collection('analyticsEvents').insertOne(doc);
    return true;
  } catch (err) {
    if (err?.code !== 11000) log.warn('analytics event dropped', { name, error: err?.message });
    return false;
  }
}

/** Fire-and-forget form for request handlers. */
export const trackLater = (db, name, o) => { void track(db, name, o); };

const recentActive = new Map();
/** At most one recruiter.active event per recruiter per day. */
export function recruiterActive(db, req, now = new Date()) {
  if (!analyticsOn() || !req.orgId || !req.userId) return;
  const day = now.toISOString().slice(0, 10);
  const key = `${req.userId}:${day}`;
  if (recentActive.get(key)) return;
  recentActive.set(key, true);
  if (recentActive.size > 20_000) recentActive.clear();
  trackLater(db, 'recruiter.active', { orgId: req.orgId, userId: req.userId, dedupe: day, now });
}

const WEEK = 7 * 86_400_000;
/** Funnel and retention per organization, for the platform admin. Test and demo traffic are left out unless asked. */
export async function analyticsSummary(db, { from, to, include = ['real'] } = {}) {
  const match = { traffic: { $in: include } };
  if (from || to) match.at = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  const rows = await db.collection('analyticsEvents').aggregate([
    { $match: match },
    { $group: { _id: { org: '$orgId', name: '$name' }, n: { $sum: 1 }, first: { $min: '$at' }, actors: { $addToSet: '$actor' } } },
  ]).toArray();
  const byOrg = new Map();
  for (const r of rows) {
    const k = String(r._id.org ?? 'none');
    const o = byOrg.get(k) ?? { orgId: r._id.org ? String(r._id.org) : null, events: {} };
    o.events[r._id.name] = { count: r.n, first: r.first, people: r.actors.filter(Boolean).length };
    byOrg.set(k, o);
  }
  const ids = [...byOrg.values()].map((o) => o.orgId).filter(Boolean).map((id) => new ObjectId(id));
  const orgs = ids.length ? await db.collection('organizations').find({ _id: { $in: ids } }).project({ name: 1 }).toArray() : [];
  const names = new Map(orgs.map((o) => [String(o._id), o.name]));

  // recruiter retention: of recruiters first active in a week, how many were active again 1-4 weeks later
  const active = await db.collection('analyticsEvents').find({ ...match, name: 'recruiter.active' }).project({ actor: 1, at: 1 }).toArray();
  const weeksBy = new Map();
  for (const e of active) {
    const w = Math.floor(new Date(e.at).getTime() / WEEK);
    (weeksBy.get(e.actor) ?? weeksBy.set(e.actor, new Set()).get(e.actor)).add(w);
  }
  const retention = [1, 2, 3, 4].map((n) => {
    let eligible = 0;
    let kept = 0;
    for (const weeks of weeksBy.values()) {
      const first = Math.min(...weeks);
      if (first + n > Math.floor(Date.now() / WEEK)) continue;
      eligible++;
      if (weeks.has(first + n)) kept++;
    }
    return { week: n, recruiters: eligible, returned: kept, pct: eligible ? Math.round((kept / eligible) * 100) : null };
  });

  const steps = ['org.created', 'candidate.joined_org', 'exam.scheduled', 'exam.started', 'exam.completed'];
  const perOrg = [...byOrg.values()].filter((o) => o.orgId).map((o) => ({
    orgId: o.orgId, name: names.get(o.orgId) ?? null,
    candidatesJoined: o.events['candidate.joined_org']?.count ?? 0,
    firstExamScheduledAt: o.events['exam.scheduled']?.first ?? null,
    examsScheduled: o.events['exam.scheduled']?.count ?? 0,
    attemptsStarted: o.events['exam.started']?.count ?? 0,
    attemptsCompleted: o.events['exam.completed']?.count ?? 0,
    activeRecruiters: o.events['recruiter.active']?.people ?? 0,
    recruiterActiveDays: o.events['recruiter.active']?.count ?? 0,
    reached: steps.filter((s) => o.events[s]).length,
  }));
  const funnel = steps.map((s) => ({ step: s, organizations: perOrg.filter((o) => byOrg.get(o.orgId)?.events[s]).length }));
  const signups = [...byOrg.values()].reduce((n, o) => n + (o.events['candidate.signed_up']?.count ?? 0), 0);
  return { include, funnel, signups, retention, organizations: perOrg.sort((a, b) => b.reached - a.reached || b.attemptsCompleted - a.attemptsCompleted) };
}
