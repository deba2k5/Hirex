// Candidate sign-in through Auth0 (OpenID Connect, authorization code + PKCE). See docs/AUTH0.md.
//   GET  /api/auth/auth0/config     is Auth0 sign-in turned on?
//   GET  /api/auth/auth0/start      redirect to Auth0's login page (?mode=signup opens its sign-up tab)
//   GET  /api/auth/auth0/callback   Auth0 redirects back here
//   POST /api/auth/auth0/exchange   { code } the app trades the one-time code for a Hirex session
//   GET  /api/auth/auth0/logout     ends the Auth0 session too, so a shared computer is left signed out
// Off unless AUTH0_DOMAIN, AUTH0_CLIENT_ID and AUTH0_CLIENT_SECRET are set. Email and password sign-in keep working.
// Auth0 only proves who the person is; Hirex still issues its own session, so roles and every route stay as they are.
import express from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { discover, exchangeCode, jwksFor, normalizeIssuer, pkce, verifyIdToken } from '../lib/oidc.js';
import { consumeToken, createToken, rateLimited } from '../lib/authTokens.js';
import { trackLater } from '../lib/analytics.js';
import { toUserDto } from '../lib/sanitize.js';
import { portalUrl } from '../lib/scheduler.js';
import { authEvents } from '../lib/metrics.js';
import { log } from '../lib/logger.js';

export const auth0Routes = express.Router();
const STATE_TTL_MS = 10 * 60_000;

/** The tenant settings, or null when Auth0 sign-in is off. */
export function auth0Config(env = process.env) {
  const domain = String(env.AUTH0_DOMAIN ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const clientId = String(env.AUTH0_CLIENT_ID ?? '').trim();
  const clientSecret = String(env.AUTH0_CLIENT_SECRET ?? '').trim();
  if (!domain || !clientId || !clientSecret) return null;
  return { domain, issuer: `https://${domain}/`, clientId, clientSecret };
}

const redirectUri = (req) => process.env.AUTH0_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/auth/auth0/callback`;
const back = (res, params) => res.redirect(302, `${portalUrl({})}/?${new URLSearchParams(params)}`);

/**
 * Finds, links or creates the candidate for verified Auth0 claims. Returns { user, created } or { error }.
 * An account is matched by its Auth0 id first; by email only when Auth0 has verified that email.
 * Recruiter and admin accounts are never signed in this way.
 */
export async function resolveCandidate(db, issuer, claims, now = new Date()) {
  const users = db.collection('users');
  const iss = normalizeIssuer(issuer);
  const sub = String(claims.sub);
  const linked = await users.findOne({ 'auth0.issuer': iss, 'auth0.sub': sub });
  if (linked) return linked.role === 'candidate' ? { user: linked, created: false } : { error: 'account_conflict' };

  const email = String(claims.email ?? '').trim().toLowerCase();
  if (!email || claims.email_verified !== true) return { error: 'email_not_verified' };
  const existing = await users.findOne({ email });
  if (existing) {
    if (existing.role !== 'candidate') return { error: 'account_conflict' };
    if (existing.auth0?.sub && existing.auth0.sub !== sub) return { error: 'account_conflict' };
    // the address is proven by Auth0, so it counts as verified here too
    await users.updateOne({ _id: existing._id }, { $set: { auth0: { issuer: iss, sub, linkedAt: now }, emailVerified: true, updatedAt: now } });
    return { user: { ...existing, auth0: { issuer: iss, sub }, emailVerified: true }, created: false };
  }

  const doc = {
    _id: new ObjectId(),
    email,
    passwordHash: null,
    displayName: String(claims.name ?? claims.nickname ?? '').trim().slice(0, 80) || email,
    // filled in on the "Complete your profile" screen before the first exam
    year: '',
    department: '',
    enrollmentNo: '',
    role: 'candidate',
    faceEnrolled: false,
    enrollmentStatus: 'pending',
    emailVerified: true,
    freeTrial: true,
    auth0: { issuer: iss, sub, linkedAt: now },
    createdAt: now,
    updatedAt: now,
  };
  try {
    await users.insertOne(doc);
  } catch (err) {
    // two callbacks for the same new person at once: the other one created the account
    if (err?.code !== 11000) throw err;
    const raced = await users.findOne({ email });
    if (raced?.role === 'candidate' && raced.auth0?.sub === sub) return { user: raced, created: false };
    return { error: 'account_conflict' };
  }
  return { user: doc, created: true };
}

auth0Routes.get('/config', (_req, res) => {
  res.json({ enabled: Boolean(auth0Config()) });
});

auth0Routes.get('/start', asyncHandler(async (req, res) => {
  const cfg = auth0Config();
  if (!cfg) return back(res, { auth0_error: 'not_configured' });
  if (rateLimited(`auth0-start:${req.ip}`, 30, 600_000)) return back(res, { auth0_error: 'rate_limited' });
  let meta;
  try {
    meta = await discover(cfg.issuer);
  } catch (err) {
    log.warn('auth0 discovery failed', { error: err.message });
    return back(res, { auth0_error: 'provider_unavailable' });
  }
  const db = await getDb();
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const { verifier, challenge } = pkce();
  await db.collection('ssoStates').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {});
  await db.collection('ssoStates').insertOne({
    _id: crypto.createHash('sha256').update(state).digest('hex'), kind: 'auth0', nonce, verifier, redirectUri: redirectUri(req),
    createdAt: new Date(), expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri(req), scope: 'openid email profile',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
    ...(req.query.mode === 'signup' ? { screen_hint: 'signup' } : {}),
  }).toString();
  res.redirect(302, url.toString());
}));

auth0Routes.get('/callback', asyncHandler(async (req, res) => {
  const cfg = auth0Config();
  if (!cfg) return back(res, { auth0_error: 'not_configured' });
  const { code, state, error } = req.query;
  if (error) return back(res, { auth0_error: error === 'access_denied' ? 'cancelled' : 'provider_refused' });
  if (typeof code !== 'string' || typeof state !== 'string') return back(res, { auth0_error: 'invalid_request' });
  const db = await getDb();
  // single-use and short-lived: a replayed or forged callback finds nothing
  const found = await db.collection('ssoStates').findOneAndDelete({
    _id: crypto.createHash('sha256').update(state).digest('hex'), kind: 'auth0', expiresAt: { $gt: new Date() },
  });
  const st = found?.value !== undefined ? found.value : found;
  if (!st?._id) return back(res, { auth0_error: 'expired' });

  let claims;
  try {
    const meta = await discover(cfg.issuer);
    const tokens = await exchangeCode({ tokenEndpoint: meta.token_endpoint, code, redirectUri: st.redirectUri, clientId: cfg.clientId, clientSecret: cfg.clientSecret, verifier: st.verifier });
    claims = verifyIdToken(tokens.id_token, { issuer: cfg.issuer, clientId: cfg.clientId, nonce: st.nonce, jwks: await jwksFor(meta.jwks_uri) });
  } catch (err) {
    log.warn('auth0 sign-in refused', { reason: err.message });
    authEvents.inc({ event: 'auth0_failed' });
    return back(res, { auth0_error: 'invalid_token' });
  }

  const r = await resolveCandidate(db, cfg.issuer, claims);
  if (r.error) {
    authEvents.inc({ event: 'auth0_failed' });
    return back(res, { auth0_error: r.error });
  }
  if (r.created) trackLater(db, 'candidate.signed_up', { userId: r.user._id, email: r.user.email, props: { via: 'auth0' } });
  const handoff = await createToken(db, r.user._id, 'auth0_login');
  authEvents.inc({ event: 'auth0_login' });
  back(res, { auth0_code: handoff });
}));

auth0Routes.post('/exchange', asyncHandler(async (req, res) => {
  const db = await getDb();
  const t = await consumeToken(db, req.body?.code, 'auth0_login');
  if (!t) return res.status(400).json({ error: 'invalid_code', detail: 'This sign-in link has expired. Please sign in again.' });
  const user = await db.collection('users').findOne({ _id: t.userId, role: 'candidate' });
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  const token = jwt.sign({ sub: String(user._id), role: 'candidate' }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: toUserDto(user) });
}));

auth0Routes.get('/logout', (_req, res) => {
  const cfg = auth0Config();
  const home = `${portalUrl({})}/`;
  if (!cfg) return res.redirect(302, home);
  const url = new URL(`https://${cfg.domain}/v2/logout`);
  url.search = new URLSearchParams({ client_id: cfg.clientId, returnTo: home }).toString();
  res.redirect(302, url.toString());
});
