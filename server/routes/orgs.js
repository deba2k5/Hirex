// Institution settings for Enterprise recruiters: licence, seats, join code and the recruiter team.
// The platform admin sees every institution.
import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { createRecruiter, joinOrg, oid, orgActive, orgDto, orgUsage, recruiterScope } from '../lib/orgs.js';
import { invalidate } from '../lib/cache.js';
import { normalizeIssuer } from '../lib/oidc.js';
import { proStatus } from '../lib/razorpay.js';
import { recordAudit } from '../lib/audit.js';
import { MAX_RETENTION_DAYS, retentionDays } from '../lib/retention.js';

export const orgRoutes = express.Router();

// a student joins their institution with the code the placement cell shares
orgRoutes.post('/join', requireAuth, requireRole('candidate'), asyncHandler(async (req, res) => {
  const db = await getDb();
  const r = await joinOrg(db, req.userId, req.body?.code);
  if (!r.ok) return res.status(r.status).json({ error: r.error, detail: r.detail });
  const me = await db.collection('users').findOne({ _id: oid(req.userId) }, { projection: { proUntil: 1, proPlan: 1 } });
  res.json({ ok: true, institution: r.org.name, pro: { ...proStatus(me), plan: me?.proPlan ?? null } });
}));

const rec = express.Router();
rec.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb, { allowExpired: true }));
// an expired institution can still see its licence and renew, but not change its team
const activeOnly = (req, res, next) => (req.org && !orgActive(req.org)
  ? res.status(403).json({ error: 'licence_expired', detail: 'Renew your licence first.' }) : next());

rec.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  if (!req.orgId) {
    const orgs = await db.collection('organizations').find({}).sort({ createdAt: -1 }).limit(300).toArray();
    const usage = await Promise.all(orgs.map((o) => orgUsage(db, o._id)));
    return res.json({ platform: true, orgs: orgs.map((o, i) => orgDto(o, usage[i])) });
  }
  const org = await db.collection('organizations').findOne({ _id: oid(req.orgId) });
  const [usage, recruiters, payments] = await Promise.all([
    orgUsage(db, org._id),
    db.collection('users').find({ orgId: org._id, role: 'recruiter' }).project({ email: 1, displayName: 1, createdAt: 1 }).sort({ createdAt: 1 }).toArray(),
    db.collection('payments').find({ orgId: org._id, status: 'paid' }).project({ planId: 1, amount: 1, paidAt: 1, paymentId: 1 }).sort({ paidAt: -1 }).limit(20).toArray(),
  ]);
  res.json({
    platform: false,
    org: orgDto(org, usage),
    me: req.userId,
    recruiters: recruiters.map((r) => ({ id: String(r._id), name: r.displayName ?? '', email: r.email, createdAt: r.createdAt })),
    payments: payments.map((p) => ({ id: String(p._id), planId: p.planId, amount: p.amount, paidAt: p.paidAt, paymentId: p.paymentId })),
  });
}));

rec.post('/recruiters', activeOnly, asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input', detail: 'Only an institution can add recruiters.' });
  const db = await getDb();
  const r = await createRecruiter(db, req.org, req.body ?? {});
  if (!r.ok) return res.status(r.status).json({ error: r.error, detail: r.detail });
  await db.collection('organizations').updateOne({ _id: oid(req.orgId) }, { $pull: { 'sso.removedEmails': r.user.email } });
  await recordAudit(db, req, { action: 'recruiter.add', target: { type: 'recruiter', id: r.user._id, label: r.user.email }, after: { name: r.user.displayName } });
  res.status(201).json({ id: String(r.user._id), name: r.user.displayName, email: r.user.email });
}));

rec.delete('/recruiters/:id', asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input' });
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  if (String(id) === req.userId) return res.status(400).json({ error: 'invalid_input', detail: 'You cannot remove your own login.' });
  const db = await getDb();
  const removed = await db.collection('users').findOneAndDelete({ _id: id, role: 'recruiter', orgId: oid(req.orgId) }, { projection: { email: 1 } });
  const gone = removed?.value !== undefined ? removed.value : removed;
  if (!gone?._id) return res.status(404).json({ error: 'not_found' });
  // a removed recruiter is not provisioned again by SSO until someone adds them back
  await db.collection('organizations').updateOne({ _id: oid(req.orgId) }, { $addToSet: { 'sso.removedEmails': gone.email } });
  await recordAudit(db, req, { action: 'recruiter.remove', target: { type: 'recruiter', id, label: gone.email } });
  res.json({ ok: true });
}));

// Single sign-on settings. The client secret is write-only: it is never sent back.
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$/;
const ssoView = (sso) => ({
  enabled: Boolean(sso?.enabled), issuer: sso?.issuer ?? '', clientId: sso?.clientId ?? '', hasClientSecret: Boolean(sso?.clientSecret),
  domains: sso?.domains ?? [], jitProvisioning: Boolean(sso?.jitProvisioning), passwordLogin: sso?.passwordLogin === 'disabled' ? 'disabled' : 'allowed',
});

rec.get('/sso', asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input', detail: 'SSO is set per institution.' });
  const db = await getDb();
  const org = await db.collection('organizations').findOne({ _id: oid(req.orgId) }, { projection: { sso: 1 } });
  res.json({ sso: ssoView(org?.sso), redirectUri: process.env.SSO_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/auth/sso/callback` });
}));

rec.put('/sso', activeOnly, asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input', detail: 'SSO is set per institution.' });
  const b = req.body ?? {};
  const db = await getDb();
  const org = await db.collection('organizations').findOne({ _id: oid(req.orgId) }, { projection: { sso: 1 } });
  const enabled = b.enabled === true;
  const issuer = normalizeIssuer(b.issuer);
  const clientId = String(b.clientId ?? '').trim().slice(0, 300);
  const clientSecret = typeof b.clientSecret === 'string' && b.clientSecret.trim() ? b.clientSecret.trim().slice(0, 500) : org?.sso?.clientSecret ?? '';
  const domains = [...new Set((Array.isArray(b.domains) ? b.domains : String(b.domains ?? '').split(/[\s,;]+/)).map((d) => String(d).trim().toLowerCase()).filter(Boolean))].slice(0, 20);
  if (enabled) {
    if (!/^https:\/\/[^\s/]+/.test(issuer)) return res.status(400).json({ error: 'invalid_input', detail: 'The issuer must be an https:// URL.' });
    if (!clientId || !clientSecret) return res.status(400).json({ error: 'invalid_input', detail: 'Enter the client ID and client secret from your identity provider.' });
    if (!domains.length || !domains.every((d) => DOMAIN_RE.test(d))) return res.status(400).json({ error: 'invalid_input', detail: 'List your institution\'s email domains, e.g. college.edu.' });
    // a domain belongs to one institution only, so nobody can route another institution's staff to their provider
    const taken = await db.collection('organizations').findOne({ _id: { $ne: oid(req.orgId) }, 'sso.domains': { $in: domains } }, { projection: { _id: 1 } });
    if (taken) return res.status(409).json({ error: 'domain_taken', detail: 'One of these domains is already used by another institution. Contact Hirex support.' });
  }
  const sso = {
    ...(org?.sso ?? {}), enabled, issuer, clientId, clientSecret, domains,
    jitProvisioning: b.jitProvisioning === true, passwordLogin: b.passwordLogin === 'disabled' ? 'disabled' : 'allowed', updatedAt: new Date(),
  };
  await db.collection('organizations').updateOne({ _id: oid(req.orgId) }, { $set: { sso } });
  invalidate('org', req.orgId);
  await recordAudit(db, req, { action: 'org.sso_change', target: { type: 'organization', id: req.orgId }, before: ssoView(org?.sso), after: ssoView(sso) });
  res.json({ sso: ssoView(sso) });
}));

rec.post('/join-code', activeOnly, asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input' });
  const db = await getDb();
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = Array.from({ length: 8 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
  await db.collection('organizations').updateOne({ _id: oid(req.orgId) }, { $set: { joinCode: code, updatedAt: new Date() } });
  invalidate('org', req.orgId);
  await recordAudit(db, req, { action: 'org.join_code_rotate', target: { type: 'organization', id: req.orgId } });
  res.json({ joinCode: code });
}));

// Data retention: how long recordings, proctoring snapshots and face templates are kept after an attempt ends.
rec.get('/retention', asyncHandler(async (req, res) => {
  const db = await getDb();
  const org = req.orgId ? await db.collection('organizations').findOne({ _id: oid(req.orgId) }, { projection: { retention: 1 } }) : null;
  const lock = await db.collection('schedulerLocks').findOne({ _id: 'retention' });
  res.json({
    own: req.orgId ? { recordingsDays: org?.retention?.recordingsDays ?? null, snapshotsDays: org?.retention?.snapshotsDays ?? null, faceDays: org?.retention?.faceDays ?? null } : null,
    effective: retentionDays(req.orgId ? org : null),
    maxDays: MAX_RETENTION_DAYS,
    lastRunAt: lock?.lastRunAt ?? null,
  });
}));

rec.put('/retention', activeOnly, asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input', detail: 'The platform default comes from RETENTION_RECORDINGS_DAYS, RETENTION_SNAPSHOTS_DAYS and RETENTION_FACE_DAYS.' });
  const read = (v) => {
    if (v === null || v === '' || v === undefined) return null;
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 1 && n <= MAX_RETENTION_DAYS ? n : undefined;
  };
  const recordingsDays = read(req.body?.recordingsDays);
  const snapshotsDays = read(req.body?.snapshotsDays);
  const faceDays = read(req.body?.faceDays);
  if (recordingsDays === undefined || snapshotsDays === undefined || faceDays === undefined) return res.status(400).json({ error: 'invalid_input', detail: `Use 1 to ${MAX_RETENTION_DAYS} days, or leave empty to keep them until an account is deleted.` });
  const db = await getDb();
  const before = (await db.collection('organizations').findOne({ _id: oid(req.orgId) }, { projection: { retention: 1 } }))?.retention ?? {};
  await db.collection('organizations').updateOne({ _id: oid(req.orgId) }, { $set: { retention: { recordingsDays, snapshotsDays, faceDays }, updatedAt: new Date() } });
  invalidate('org', req.orgId);
  await recordAudit(db, req, { action: 'org.retention_change', target: { type: 'organization', id: req.orgId }, before: { recordingsDays: before.recordingsDays ?? null, snapshotsDays: before.snapshotsDays ?? null, faceDays: before.faceDays ?? null }, after: { recordingsDays, snapshotsDays, faceDays } });
  res.json({ recordingsDays, snapshotsDays, faceDays });
}));

orgRoutes.use('/', rec);
