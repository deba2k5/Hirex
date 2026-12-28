// OpenID Connect sign-in for institution recruiters. See docs/SSO.md.
//   GET  /api/auth/sso/discover?email=   does this address's institution use SSO?
//   GET  /api/auth/sso/start?email=      redirect to the institution's identity provider
//   GET  /api/auth/sso/callback          the provider redirects back here
//   POST /api/auth/sso/exchange          { code } the app trades the one-time code for a session
//   GET/PUT /api/org/sso                 (see routes/orgs.js) the institution's SSO settings
// The organization is never taken from the request or from a token claim: it comes from the institution's own
// configuration, chosen by the email domain and confirmed by the provider's verified email.
import express from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { discover, exchangeCode, jwksFor, normalizeIssuer, pkce, verifyIdToken } from '../lib/oidc.js';
import { consumeToken, createToken, rateLimited } from '../lib/authTokens.js';
import { orgActive, takeSeat } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { toUserDto } from '../lib/sanitize.js';
import { portalUrl } from '../lib/scheduler.js';
import { authEvents } from '../lib/metrics.js';
import { log } from '../lib/logger.js';

export const ssoRoutes = express.Router();
const STATE_TTL_MS = 10 * 60_000;

const domainOf = (email) => String(email ?? '').trim().toLowerCase().split('@')[1] ?? '';
/** The one institution whose SSO settings claim this email domain. */
export const orgForEmail = async (db, email) => {
  const domain = domainOf(email);
  if (!domain) return null;
  return db.collection('organizations').findOne({ 'sso.enabled': true, 'sso.domains': domain });
};
const redirectUri = (req) => process.env.SSO_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/auth/sso/callback`;
const back = (res, params) => res.redirect(302, `${portalUrl({})}/?${new URLSearchParams(params)}`);

ssoRoutes.get('/discover', asyncHandler(async (req, res) => {
  const db = await getDb();
  const org = await orgForEmail(db, req.query.email);
  res.json({ sso: Boolean(org), institution: org?.name ?? null, passwordLogin: org ? org.sso.passwordLogin !== 'disabled' : true });
}));

ssoRoutes.get('/start', asyncHandler(async (req, res) => {
  if (rateLimited(`sso-start:${req.ip}`, 30, 600_000)) return back(res, { sso_error: 'rate_limited' });
  const db = await getDb();
  const email = String(req.query.email ?? '').trim().toLowerCase();
  const org = await orgForEmail(db, email);
  if (!org) return back(res, { sso_error: 'not_configured' });
  let meta;
  try {
    meta = await discover(org.sso.issuer);
  } catch (err) {
    log.warn('sso discovery failed', { orgId: String(org._id), error: err.message });
    return back(res, { sso_error: 'provider_unavailable' });
  }
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const { verifier, challenge } = pkce();
  await db.collection('ssoStates').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {});
  await db.collection('ssoStates').insertOne({
    _id: crypto.createHash('sha256').update(state).digest('hex'), orgId: org._id, nonce, verifier, redirectUri: redirectUri(req), createdAt: new Date(), expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: org.sso.clientId, redirect_uri: redirectUri(req), scope: 'openid email profile',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', ...(email ? { login_hint: email } : {}),
  }).toString();
  res.redirect(302, url.toString());
}));

/** Finds or provisions the recruiter for verified claims. Returns { user } or { error }. */
async function resolveRecruiter(db, org, claims) {
  const issuer = normalizeIssuer(org.sso.issuer);
  const email = String(claims.email ?? '').toLowerCase();
  const users = db.collection('users');
  const linked = await users.findOne({ 'sso.issuer': issuer, 'sso.sub': String(claims.sub) });
  if (linked) {
    if (linked.role !== 'recruiter' || String(linked.orgId ?? '') !== String(org._id)) return { error: 'account_conflict' };
    return { user: linked };
  }
  if (claims.email_verified !== true || !email) return { error: 'email_not_verified' };
  if (!(org.sso.domains ?? []).includes(domainOf(email))) return { error: 'domain_not_allowed' };
  const existing = await users.findOne({ email });
  if (existing) {
    // an account is linked only inside its own institution; anything else is refused, never merged
    if (existing.role !== 'recruiter' || String(existing.orgId ?? '') !== String(org._id)) return { error: 'account_conflict' };
    if (existing.sso?.sub && existing.sso.sub !== String(claims.sub)) return { error: 'account_conflict' };
    await users.updateOne({ _id: existing._id }, { $set: { sso: { issuer, sub: String(claims.sub), linkedAt: new Date() } } });
    await recordAudit(db, { userId: String(existing._id), role: 'recruiter' }, { action: 'recruiter.sso_link', orgId: org._id, target: { type: 'recruiter', id: existing._id, label: email } });
    return { user: { ...existing, sso: { issuer, sub: String(claims.sub) } } };
  }
  if (!org.sso.jitProvisioning) return { error: 'not_provisioned' };
  if ((org.sso.removedEmails ?? []).includes(email)) return { error: 'account_removed' };
  const now = new Date();
  const doc = {
    _id: new ObjectId(), email, passwordHash: null, displayName: String(claims.name ?? '').slice(0, 80) || email, role: 'recruiter', orgId: org._id,
    sso: { issuer, sub: String(claims.sub), linkedAt: now }, provisionedBy: 'sso', createdAt: now, updatedAt: now,
  };
  const seat = await takeSeat({
    limit: org.seats.recruiters,
    count: () => users.countDocuments({ orgId: org._id, role: 'recruiter' }),
    claim: async () => { await users.insertOne(doc); return true; },
    release: () => users.deleteOne({ _id: doc._id }),
  });
  if (seat !== 'ok') return { error: 'seats_full' };
  await recordAudit(db, { userId: String(doc._id), role: 'recruiter' }, { action: 'recruiter.sso_provision', orgId: org._id, target: { type: 'recruiter', id: doc._id, label: email }, after: { issuer } });
  return { user: doc };
}

ssoRoutes.get('/callback', asyncHandler(async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return back(res, { sso_error: 'provider_refused' });
  if (typeof code !== 'string' || typeof state !== 'string') return back(res, { sso_error: 'invalid_request' });
  const db = await getDb();
  // the state is single-use and expires: a replayed or forged callback finds nothing
  const found = await db.collection('ssoStates').findOneAndDelete({ _id: crypto.createHash('sha256').update(state).digest('hex'), expiresAt: { $gt: new Date() } });
  const st = found?.value !== undefined ? found.value : found;
  if (!st?._id) return back(res, { sso_error: 'expired' });
  const org = await db.collection('organizations').findOne({ _id: st.orgId });
  if (!org?.sso?.enabled) return back(res, { sso_error: 'not_configured' });
  if (!orgActive(org)) return back(res, { sso_error: 'licence_expired' });

  let claims;
  try {
    const meta = await discover(org.sso.issuer);
    const tokens = await exchangeCode({ tokenEndpoint: meta.token_endpoint, code, redirectUri: st.redirectUri, clientId: org.sso.clientId, clientSecret: org.sso.clientSecret, verifier: st.verifier });
    claims = verifyIdToken(tokens.id_token, { issuer: org.sso.issuer, clientId: org.sso.clientId, nonce: st.nonce, jwks: await jwksFor(meta.jwks_uri) });
  } catch (err) {
    log.warn('sso sign-in refused', { orgId: String(org._id), reason: err.message });
    authEvents.inc({ event: 'sso_failed' });
    return back(res, { sso_error: 'invalid_token' });
  }
  const r = await resolveRecruiter(db, org, claims);
  if (r.error) {
    authEvents.inc({ event: 'sso_failed' });
    return back(res, { sso_error: r.error });
  }
  const handoff = await createToken(db, r.user._id, 'sso_login');
  authEvents.inc({ event: 'sso_login' });
  back(res, { sso_code: handoff });
}));

ssoRoutes.post('/exchange', asyncHandler(async (req, res) => {
  const db = await getDb();
  const t = await consumeToken(db, req.body?.code, 'sso_login');
  if (!t) return res.status(400).json({ error: 'invalid_code', detail: 'This sign-in link has expired. Please sign in again.' });
  const user = await db.collection('users').findOne({ _id: t.userId, role: 'recruiter' });
  if (!user?.orgId) return res.status(401).json({ error: 'unauthorized' });
  const token = jwt.sign({ sub: String(user._id), role: 'recruiter', org: String(user.orgId) }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: toUserDto(user) });
}));
