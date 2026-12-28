import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { authEvents } from '../lib/metrics.js';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { toUserDto } from '../lib/sanitize.js';
import { trackLater } from '../lib/analytics.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { tickInBackground } from '../lib/scheduler.js';
import { joinOrg } from '../lib/orgs.js';
import { sendVerification } from './account.js';
import { log } from '../lib/logger.js';

const router = express.Router();
const TOKEN_EXPIRY = '7d';

function issueToken(user) {
  const claims = { sub: user._id.toString(), role: user.role };
  if (user.role === 'recruiter' && user.orgId) claims.org = String(user.orgId);
  return jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
}

router.post('/signup', asyncHandler(async (req, res) => {
  const { name, email, year, department, enrollmentNo, password, institutionCode } = req.body ?? {};
  if (
    typeof name !== 'string' ||
    typeof email !== 'string' ||
    typeof year !== 'string' ||
    typeof department !== 'string' ||
    typeof enrollmentNo !== 'string' ||
    typeof password !== 'string' ||
    !name.trim() ||
    !email.trim() ||
    !year.trim() ||
    !department.trim() ||
    !enrollmentNo.trim() ||
    password.length < 6
  ) {
    return res.status(400).json({
      error: 'invalid_input',
      detail: 'name, email, year, department, enrollmentNo, and a password of 6+ characters are required.',
    });
  }

  const db = await getDb();
  const users = db.collection('users');

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await users.findOne({ email: normalizedEmail });
  if (existing) return res.status(409).json({ error: 'email_taken' });

  const passwordHash = await hashPassword(password);
  const now = new Date();
  const doc = {
    email: normalizedEmail,
    passwordHash,
    displayName: name,
    year: String(year).trim(),
    department: String(department).trim(),
    enrollmentNo: String(enrollmentNo).trim(),
    role: 'candidate',
    faceEnrolled: false,
    enrollmentStatus: 'pending',
    emailVerified: false,
    createdAt: now,
    updatedAt: now,
  };
  if (institutionCode && String(institutionCode).trim()) {
    // check the code before creating the account, so a typo doesn't leave an account outside the institution
    const org = await db.collection('organizations').findOne({ joinCode: String(institutionCode).trim().toUpperCase() });
    if (!org) return res.status(400).json({ error: 'invalid_code', detail: 'No institution uses that code. Check it with your placement cell, or leave it empty.' });
  }
  doc.freeTrial = true; // new accounts: one free attempt per section (see POST /api/exam/sessions)
  const { insertedId } = await users.insertOne(doc);
  doc._id = insertedId;
  authEvents.inc({ event: 'signup' });
  trackLater(db, 'candidate.signed_up', { userId: insertedId, email: normalizedEmail, props: { via: institutionCode && String(institutionCode).trim() ? 'institution_code' : 'self' } });
  if (institutionCode && String(institutionCode).trim()) {
    const joined = await joinOrg(db, insertedId, institutionCode);
    if (!joined.ok) {
      await users.deleteOne({ _id: insertedId });
      return res.status(joined.status).json({ error: joined.error, detail: joined.detail });
    }
    Object.assign(doc, await users.findOne({ _id: insertedId }, { projection: { orgId: 1, proUntil: 1 } }));
  }
  // the account works at once; the emailed link confirms the address
  await sendVerification(db, doc).catch((err) => log.warn('verification email failed', { error: err.message }));

  res.status(201).json({ token: issueToken(doc), user: toUserDto(doc) });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'invalid_input' });
  }

  const db = await getDb();
  const user = await db.collection('users').findOne({ email: email.trim().toLowerCase(), role: 'candidate' });
  if (!user) {
    authEvents.inc({ event: 'login_failed' });
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  const { ok, upgrade } = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    authEvents.inc({ event: 'login_failed' });
    return res.status(401).json({ error: 'invalid_credentials' });
  }
  if (upgrade) {
    // move legacy bcrypt hashes to scrypt without delaying the reply
    hashPassword(password)
      .then((passwordHash) => db.collection('users').updateOne({ _id: user._id }, { $set: { passwordHash } }))
      .catch(() => {});
  }
  authEvents.inc({ event: 'login' });

  res.json({ token: issueToken(user), user: toUserDto(user) });
}));

/** Constant-time string comparison (hashing first makes the lengths equal). */
function sameSecret(a, b) {
  const h = (v) => createHash('sha256').update(String(v)).digest();
  return timingSafeEqual(h(a), h(b));
}

router.post('/recruiter-login', asyncHandler(async (req, res) => {
  const { id, password } = req.body ?? {};
  // stray spaces or a trailing newline (common when an env value is pasted) must not lock the admin out; the ID ignores case
  const configuredId = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const configuredPassword = process.env.ADMIN_PASSWORD?.trim();
  if (typeof id !== 'string' || typeof password !== 'string') return res.status(401).json({ error: 'invalid_credentials' });
  const hasConfiguredAdmin = Boolean(configuredId && configuredPassword);
  const matchesConfiguredAdmin = hasConfiguredAdmin && sameSecret(id.trim().toLowerCase(), configuredId) && sameSecret(password.trim(), configuredPassword);
  if (!matchesConfiguredAdmin) {
    // an institution's recruiter (Enterprise licence)
    const db = await getDb();
    const rec = await db.collection('users').findOne({ email: id.trim().toLowerCase(), role: 'recruiter' });
    // an institution can require its recruiters to use its identity provider
    const recOrg = rec?.orgId ? await db.collection('organizations').findOne({ _id: rec.orgId }, { projection: { 'sso.enabled': 1, 'sso.passwordLogin': 1 } }) : null;
    if (recOrg?.sso?.enabled && recOrg.sso.passwordLogin === 'disabled') {
      return res.status(403).json({ error: 'sso_required', detail: 'Your institution signs you in through its own login. Use "Sign in with your institution".' });
    }
    const ok = rec ? (await verifyPassword(password, rec.passwordHash)).ok : false;
    if (!ok) {
      authEvents.inc({ event: 'recruiter_login_failed' });
      return res.status(401).json({ error: 'invalid_credentials' });
    }
    // an expired institution may still sign in: the console shows the licence and the renew button
    const org = rec.orgId ? await db.collection('organizations').findOne({ _id: rec.orgId }, { projection: { _id: 1 } }) : null;
    if (!org) return res.status(401).json({ error: 'invalid_credentials' });
    authEvents.inc({ event: 'recruiter_login' });
    return res.json({ token: issueToken(rec), user: toUserDto(rec) });
  }
  authEvents.inc({ event: 'recruiter_login' });
  const recruiter = {
    _id: new ObjectId('000000000000000000000001'),
    email: configuredId,
    displayName: 'Hirex Administrator',
    role: 'recruiter',
  };
  res.json({ token: issueToken(recruiter), user: toUserDto(recruiter) });
}));

// Presence: the candidate app pings this every ~25 s, so the recruiter dashboard can show who is online.
const lastBeat = new Map();
router.post('/heartbeat', requireAuth, asyncHandler(async (req, res) => {
  const page = typeof req.body?.page === 'string' ? req.body.page.slice(0, 40) : null;
  void tickInBackground(); // candidates online drive the mail agent's clock (reminders go out on time without a cron)
  // presence only needs ~1 write a minute per candidate: skip writes that would change nothing visible
  const last = lastBeat.get(req.userId);
  if (last && last.page === page && Date.now() - last.at < 45_000) return res.json({ ok: true });
  lastBeat.set(req.userId, { page, at: Date.now() });
  if (lastBeat.size > 50_000) lastBeat.clear();
  const db = await getDb();
  await db.collection('users').updateOne(
    { _id: new ObjectId(req.userId), role: 'candidate' },
    { $set: { lastSeenAt: new Date(), currentPage: page } },
  );
  res.json({ ok: true });
}));

// A candidate fills in or corrects their profile (Auth0 sign-ups start without one).
router.put('/profile', requireAuth, asyncHandler(async (req, res) => {
  if (req.role !== 'candidate') return res.status(403).json({ error: 'forbidden' });
  const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const update = {
    displayName: field(req.body?.name, 80),
    year: field(req.body?.year, 20),
    department: field(req.body?.department, 80),
    enrollmentNo: field(req.body?.enrollmentNo, 40),
  };
  if (Object.values(update).some((v) => !v)) {
    return res.status(400).json({ error: 'invalid_input', detail: 'Name, year, department and enrollment number are all required.' });
  }
  const db = await getDb();
  const users = db.collection('users');
  const r = await users.updateOne({ _id: new ObjectId(req.userId), role: 'candidate' }, { $set: { ...update, updatedAt: new Date() } });
  if (!r.matchedCount) return res.status(404).json({ error: 'not_found' });
  res.json({ user: toUserDto(await users.findOne({ _id: new ObjectId(req.userId) })) });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const db = await getDb();
  const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId) });
  if (!user) return res.status(404).json({ error: 'not_found' });
  res.json({ user: toUserDto(user) });
}));

export default router;
