// Institutions (Enterprise licences): seats, validity, join codes and per-institution data scoping.
// The env-configured admin is the platform owner (no org) and sees everything; an institution's recruiters see only
// their own students, exams and emails.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { cached, invalidate } from './cache.js';
import { hashPassword } from './passwords.js';
import { log } from './logger.js';

/** Amounts in paise. */
export const ENTERPRISE_PLANS = {
  ent_quarter: { id: 'ent_quarter', name: 'Enterprise · 3 months', amount: 2_000_000, days: 91, recruiters: 2, students: 500 },
  ent_year: { id: 'ent_year', name: 'Enterprise · 1 year', amount: 6_000_000, days: 365, recruiters: 2, students: 500, best: true },
};
export const ENTERPRISE_PERKS = [
  '2 recruiter logins for your placement cell',
  'Up to 500 students, each with Hirex Pro included',
  'Scheduled exams from your own question papers',
  'Mail agent: schedules and 30-minute reminders',
  'AI voice interviews, proctoring and AI marking',
  'Your institution\'s data kept separate from others',
];

export const oid = (v) => { try { return v ? new ObjectId(String(v)) : null; } catch { return null; } };
export const orgActive = (org) => Boolean(org && org.validUntil && new Date(org.validUntil) > new Date());

export async function getOrg(db, orgId) {
  const id = oid(orgId);
  if (!id) return null;
  return cached('org', String(id), 15_000, () => db.collection('organizations').findOne({ _id: id }));
}

function newJoinCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(8), (b) => abc[b % abc.length]).join('');
}

/** Middleware for recruiter routes: an institution's recruiter needs an active licence. Sets req.org. */
export function recruiterScope(getDbFn, { allowExpired = false } = {}) {
  return async (req, res, next) => {
    if (req.role !== 'recruiter' || !req.orgId) return next();
    try {
      const db = await getDbFn();
      // a removed recruiter's token stops working straight away
      const [org, me] = await Promise.all([
        getOrg(db, req.orgId),
        db.collection('users').findOne({ _id: oid(req.userId), role: 'recruiter', orgId: oid(req.orgId) }, { projection: { _id: 1 } }),
      ]);
      if (!org || !me) return res.status(401).json({ error: 'unauthorized', detail: 'This login is no longer active.' });
      req.org = org;
      if (!allowExpired && !orgActive(org)) return res.status(403).json({ error: 'licence_expired', detail: 'Your Hirex Enterprise licence has expired. Renew it under Institution to continue.' });
      next();
    } catch (err) { next(err); }
  };
}
/** Platform-owner-only routes (system health, all payments). */
export const platformOnly = (req, res, next) => (req.orgId ? res.status(403).json({ error: 'forbidden' }) : next());

/** Mongo filter for the students a recruiter may see. */
export const studentScope = (req) => (req.orgId ? { orgId: oid(req.orgId) } : {});
/** Mongo filter for the scheduled exams a recruiter may see. */
export const examScope = (req) => (req.orgId ? { orgId: oid(req.orgId) } : {});
/** May this recruiter see this student? */
export const canSeeStudent = (req, user) => !req.orgId || (user && String(user.orgId ?? '') === String(req.orgId));

export async function orgUsage(db, orgId) {
  const id = oid(orgId);
  const [students, recruiters] = await Promise.all([
    db.collection('users').countDocuments({ orgId: id, role: 'candidate' }),
    db.collection('users').countDocuments({ orgId: id, role: 'recruiter' }),
  ]);
  return { students, recruiters };
}

/** Puts a student in an institution by join code (checks licence and the student cap) and gives them Pro. */
export async function joinOrg(db, userId, code) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(c)) return { ok: false, status: 400, error: 'invalid_code', detail: 'That institution code is not valid.' };
  const org = await db.collection('organizations').findOne({ joinCode: c });
  if (!org) return { ok: false, status: 404, error: 'invalid_code', detail: 'No institution uses that code.' };
  if (!orgActive(org)) return { ok: false, status: 403, error: 'licence_expired', detail: "This institution's licence has expired." };
  const user = await db.collection('users').findOne({ _id: oid(userId) }, { projection: { orgId: 1, role: 1 } });
  if (!user || user.role !== 'candidate') return { ok: false, status: 403, error: 'forbidden' };
  if (user.orgId && String(user.orgId) === String(org._id)) return { ok: true, org, already: true };
  if (user.orgId) return { ok: false, status: 409, error: 'already_member', detail: 'Your account already belongs to an institution.' };
  const { students } = await orgUsage(db, org._id);
  if (students >= org.seats.students) return { ok: false, status: 409, error: 'seats_full', detail: `This institution has reached its ${org.seats.students}-student limit.` };
  await db.collection('users').updateOne({ _id: user._id }, { $set: { orgId: org._id, joinedOrgAt: new Date() }, $max: { proUntil: new Date(org.validUntil) } });
  return { ok: true, org };
}

export async function createRecruiter(db, org, { name, email, password }) {
  const e = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, status: 400, error: 'invalid_input', detail: 'Enter a valid email address.' };
  if (typeof password !== 'string' || password.length < 8) return { ok: false, status: 400, error: 'invalid_input', detail: 'The password needs at least 8 characters.' };
  if (await db.collection('users').findOne({ email: e })) return { ok: false, status: 409, error: 'email_taken', detail: 'An account with that email already exists.' };
  const { recruiters } = await orgUsage(db, org._id);
  if (recruiters >= org.seats.recruiters) return { ok: false, status: 409, error: 'seats_full', detail: `Your licence includes ${org.seats.recruiters} recruiter logins.` };
  const now = new Date();
  const doc = { email: e, passwordHash: await hashPassword(password), displayName: String(name ?? '').trim().slice(0, 80) || e, role: 'recruiter', orgId: org._id, createdAt: now, updatedAt: now };
  const { insertedId } = await db.collection('users').insertOne(doc);
  return { ok: true, user: { ...doc, _id: insertedId } };
}

/**
 * Applies a paid Enterprise order: creates the institution and its first recruiter, or renews an existing licence.
 * Called once per order (settleOrder guarantees that).
 */
export async function applyEnterprise(db, pay) {
  const plan = ENTERPRISE_PLANS[pay.planId];
  const orgs = db.collection('organizations');
  let org;
  if (pay.orgId) {
    org = await orgs.findOne({ _id: pay.orgId });
    const base = orgActive(org) ? new Date(org.validUntil) : new Date();
    const validUntil = new Date(base.getTime() + plan.days * 86_400_000);
    await orgs.updateOne({ _id: org._id }, { $set: { validUntil, plan: plan.id, seats: { recruiters: plan.recruiters, students: plan.students }, updatedAt: new Date() } });
    org = { ...org, validUntil };
  } else {
    const p = pay.pendingOrg;
    const now = new Date();
    org = {
      _id: new ObjectId(), name: p.institution, plan: plan.id, seats: { recruiters: plan.recruiters, students: plan.students },
      validUntil: new Date(now.getTime() + plan.days * 86_400_000), joinCode: newJoinCode(),
      contact: { name: p.name, email: p.email, phone: p.phone }, createdAt: now, updatedAt: now,
    };
    await orgs.insertOne(org);
    const existing = await db.collection('users').findOne({ email: p.email });
    if (!existing) {
      await db.collection('users').insertOne({ email: p.email, passwordHash: p.passwordHash, displayName: p.name || p.email, role: 'recruiter', orgId: org._id, createdAt: now, updatedAt: now });
    } else {
      log.warn('enterprise: purchaser email already registered; recruiter not created', { orgId: String(org._id) });
    }
    await db.collection('payments').updateOne({ _id: pay._id }, { $set: { orgId: org._id }, $unset: { 'pendingOrg.passwordHash': '' } });
  }
  invalidate('org', String(org._id));
  // every student of the institution has Pro for as long as the licence runs
  await db.collection('users').updateMany({ orgId: org._id, role: 'candidate' }, { $max: { proUntil: new Date(org.validUntil) } });
  return org;
}

export function orgDto(org, usage) {
  return {
    id: String(org._id), name: org.name, plan: org.plan, planName: ENTERPRISE_PLANS[org.plan]?.name ?? org.plan,
    validUntil: org.validUntil, active: orgActive(org), seats: org.seats, usage: usage ?? null, joinCode: org.joinCode,
    contact: org.contact ?? null, createdAt: org.createdAt,
  };
}
