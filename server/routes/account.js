// Email verification and password recovery, mounted beside the auth routes at /api/auth.
//   POST /verify-email              { token }            confirm an address (single-use link, 24 h)
//   POST /resend-verification       (signed in)          send a new link
//   POST /password-reset/request    { email }            always the same neutral answer
//   POST /password-reset/confirm    { token, password }  set a new password (single-use link, 30 min)
// Nothing here reveals whether an account exists. Account data and exam attempts are untouched by a reset.
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { hashPassword } from '../lib/passwords.js';
import { consumeToken, createToken, rateLimited, recentTokens, revokeTokens } from '../lib/authTokens.js';
import { enqueueRaw, drainOutbox, portalUrl } from '../lib/scheduler.js';
import { recordAudit } from '../lib/audit.js';
import { authEvents } from '../lib/metrics.js';
import { log } from '../lib/logger.js';

export const accountRoutes = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NEUTRAL = { ok: true, detail: 'If an account uses that email, a reset link is on its way. It works once, for 30 minutes.' };

/** Queues an email (resolves once it is in the outbox) and sends it in the background. */
async function mail(db, to, subject, lines, link) {
  const html = `<p>${lines.map(esc).join('</p><p>')}</p>${link ? `<p><a href="${esc(link.href)}">${esc(link.label)}</a></p>` : ''}<p style="color:#888">Hirex</p>`;
  const text = `${lines.join('\n\n')}${link ? `\n\n${link.label}: ${link.href}` : ''}`;
  try {
    await enqueueRaw(db, { to, subject, html, text, kind: 'account' });
    void drainOutbox(db, { budgetMs: 8_000 }).catch((err) => log.warn('account email failed', { error: err.message }));
  } catch (err) {
    log.warn('account email failed', { error: err.message });
  }
}

/** Sends a verification link to a new or unverified account. */
export async function sendVerification(db, user) {
  const token = await createToken(db, user._id, 'verify_email');
  await mail(db, user.email, 'Confirm your email for Hirex', [
    `Hi ${String(user.displayName ?? '').split(/\s+/)[0] || 'there'},`,
    'Please confirm this is your email address. The link works once and expires in 24 hours.',
    'If you did not create a Hirex account, ignore this email.',
  ], { href: `${portalUrl({})}/?verify=${token}`, label: 'Confirm my email' });
}

accountRoutes.post('/verify-email', asyncHandler(async (req, res) => {
  const db = await getDb();
  const t = await consumeToken(db, req.body?.token, 'verify_email');
  if (!t) return res.status(400).json({ error: 'invalid_token', detail: 'This link is invalid, used or expired. Sign in and ask for a new one.' });
  await db.collection('users').updateOne({ _id: t.userId }, { $set: { emailVerified: true, emailVerifiedAt: new Date(), updatedAt: new Date() } });
  authEvents.inc({ event: 'email_verified' });
  res.json({ ok: true });
}));

accountRoutes.post('/resend-verification', requireAuth, asyncHandler(async (req, res) => {
  const db = await getDb();
  const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId) }, { projection: { email: 1, displayName: 1, emailVerified: 1 } });
  if (!user) return res.status(404).json({ error: 'not_found' });
  if (user.emailVerified !== false) return res.json({ ok: true, alreadyVerified: true });
  if (rateLimited(`verify:${req.userId}`, 3, 3600_000) || (await recentTokens(db, user._id, 'verify_email', 3600_000)) >= 3) {
    return res.status(429).json({ error: 'rate_limited', detail: 'Too many emails. Try again in an hour.' });
  }
  await sendVerification(db, user);
  res.json({ ok: true });
}));

accountRoutes.post('/password-reset/request', asyncHandler(async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'invalid_input', detail: 'Enter a valid email address.' });
  // the same answer whether or not the account exists, and whether or not a limit was hit
  if (rateLimited(`reset-ip:${req.ip}`, 10, 3600_000) || rateLimited(`reset-email:${email}`, 3, 3600_000)) return res.json(NEUTRAL);
  const db = await getDb();
  const user = await db.collection('users').findOne({ email, role: { $in: ['candidate', 'recruiter'] } }, { projection: { email: 1, displayName: 1, passwordHash: 1 } });
  if (user && (await recentTokens(db, user._id, 'reset_password', 3600_000)) < 3) {
    const token = await createToken(db, user._id, 'reset_password');
    // replying without waiting for the mail keeps the timing the same for known and unknown addresses
    void mail(db, user.email, 'Reset your Hirex password', [
      'Someone asked to reset the password for this Hirex account.',
      'The link works once and expires in 30 minutes. Your exams, results and reports stay as they are.',
      'If it was not you, ignore this email: your password does not change.',
    ], { href: `${portalUrl({})}/?reset=${token}`, label: 'Choose a new password' });
  }
  authEvents.inc({ event: 'password_reset_requested' });
  res.json(NEUTRAL);
}));

accountRoutes.post('/password-reset/confirm', asyncHandler(async (req, res) => {
  const password = req.body?.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    return res.status(400).json({ error: 'invalid_input', detail: 'Choose a password of at least 8 characters.' });
  }
  if (rateLimited(`reset-confirm:${req.ip}`, 20, 3600_000)) return res.status(429).json({ error: 'rate_limited', detail: 'Too many attempts. Try again later.' });
  const db = await getDb();
  const t = await consumeToken(db, req.body?.token, 'reset_password');
  if (!t) return res.status(400).json({ error: 'invalid_token', detail: 'This link is invalid, used or expired. Ask for a new one.' });
  const user = await db.collection('users').findOne({ _id: t.userId }, { projection: { email: 1, orgId: 1, role: 1 } });
  if (!user) return res.status(400).json({ error: 'invalid_token', detail: 'This link is invalid, used or expired. Ask for a new one.' });
  const now = new Date();
  // only the password changes: profile, attempts and results are kept; opening the emailed link also proves the address
  await db.collection('users').updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), passwordChangedAt: now, emailVerified: true, updatedAt: now } });
  await revokeTokens(db, user._id, 'reset_password');
  await recordAudit(db, { userId: String(user._id), role: user.role }, { action: 'account.password_reset', orgId: user.orgId ?? null, target: { type: user.role, id: user._id } });
  void mail(db, user.email, 'Your Hirex password was changed', [
    `The password for this Hirex account was changed on ${now.toUTCString()}.`,
    'If you did not do this, reset it again straight away and tell your placement cell.',
  ], { href: portalUrl({}), label: 'Open Hirex' });
  authEvents.inc({ event: 'password_reset' });
  res.json({ ok: true });
}));
