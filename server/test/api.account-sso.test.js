// Email verification and password recovery (#24), and OIDC single sign-on for recruiters (#23), through the
// real routes. A fake identity provider with a real RSA key signs the ID tokens. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { hashPassword } from '../lib/passwords.js';
import { verifyIdToken } from '../lib/oidc.js';

let api;
const ISSUER = 'https://idp.example.test';
const CLIENT_ID = 'hirex-client';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
const { privateKey: strangerKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const issued = new Map(); // code -> claims the fake provider puts in the ID token

function sign(claims, key = privateKey, kid = 'k1') {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'RS256', typ: 'JWT', kid });
  const body = enc(claims);
  return `${head}.${body}.${crypto.sign('sha256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { APP_URL: 'https://app.example.test' } });
  process.env.APP_URL = 'https://app.example.test'; // the harness clears it; links in emails point here
  const inner = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith(ISSUER)) return inner(input, init);
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return Response.json({ issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/jwks` });
    }
    if (url === `${ISSUER}/jwks`) return Response.json({ keys: [jwk] });
    if (url === `${ISSUER}/token`) {
      const form = new URLSearchParams(init.body);
      const grant = issued.get(form.get('code'));
      if (!grant || form.get('client_secret') !== 'idp-secret' || !form.get('code_verifier')) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      issued.delete(form.get('code'));
      return Response.json({ id_token: grant.token ?? sign(grant.claims), token_type: 'Bearer' });
    }
    throw new Error(`unexpected IdP call ${url}`);
  };
});
after(async () => api?.close());

/** The newest account email to `to`, waiting briefly for background sends (and newer than `after`). */
async function latestMail(to, { after = 0, subject } = {}) {
  for (let i = 0; i < 50; i++) {
    const m = await api.db.collection('mailOutbox').find({ to, kind: 'account', createdAt: { $gt: new Date(after) }, ...(subject ? { subject } : {}) }).sort({ createdAt: -1 }).limit(1).next();
    if (m) return m;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no email to ${to}`);
}
const linkToken = (mail, param) => new URL(/https:\/\/app\.example\.test\/\?[^\s"<]+/.exec(mail.text)[0]).searchParams.get(param);

test('a new candidate verifies their email with a single-use link', dbTest, async () => {
  const email = `v_${new ObjectId()}@example.test`;
  const signup = await api.call('POST', '/api/auth/signup', { name: 'Asha', email, year: '3', department: 'CSE', enrollmentNo: 'E1', password: 'secret123' });
  assert.equal(signup.body.user.emailVerified, false);
  const token = linkToken(await latestMail(email), 'verify');
  assert.ok(token && token.length >= 40);
  assert.equal(await api.db.collection('authTokens').countDocuments({ tokenHash: token }), 0, 'only a hash is stored');

  assert.equal((await api.call('POST', '/api/auth/verify-email', { token: 'x'.repeat(43) })).status, 400);
  assert.equal((await api.call('POST', '/api/auth/verify-email', { token })).status, 200);
  assert.equal((await api.call('POST', '/api/auth/verify-email', { token })).status, 400, 'a link works once');
  const me = await api.call('GET', '/api/auth/me', undefined, signup.body.token);
  assert.equal(me.body.user.emailVerified, true);
  assert.equal((await api.call('POST', '/api/auth/resend-verification', {}, signup.body.token)).body.alreadyVerified, true);
});

test('password reset answers the same for known and unknown emails, and its link expires and works once', dbTest, async () => {
  const user = await api.candidate({ passwordHash: await hashPassword('old-password') });
  await api.db.collection('examSessions').insertOne({ userId: user._id, status: 'in_progress', section: 'aptitude', startedAt: new Date() });
  const unknown = await api.call('POST', '/api/auth/password-reset/request', { email: 'nobody@example.test' });
  const known = await api.call('POST', '/api/auth/password-reset/request', { email: user.email.toUpperCase() });
  assert.deepEqual(known.body, unknown.body, 'no enumeration');
  assert.equal(known.status, unknown.status);
  const token = linkToken(await latestMail(user.email, { subject: 'Reset your Hirex password' }), 'reset');

  assert.equal((await api.call('POST', '/api/auth/password-reset/confirm', { token, password: 'short' })).status, 400);
  assert.equal((await api.call('POST', '/api/auth/password-reset/confirm', { token, password: 'new-password' })).status, 200);
  assert.equal((await api.call('POST', '/api/auth/password-reset/confirm', { token, password: 'another-one' })).status, 400, 'no reuse');
  assert.equal((await api.call('POST', '/api/auth/login', { email: user.email, password: 'old-password' })).status, 401);
  assert.equal((await api.call('POST', '/api/auth/login', { email: user.email, password: 'new-password' })).status, 200);
  assert.equal(await api.db.collection('examSessions').countDocuments({ userId: user._id, status: 'in_progress' }), 1, 'the active attempt is kept');
  assert.ok(await latestMail(user.email, { subject: 'Your Hirex password was changed' }));

  // an expired link does nothing
  const asked = Date.now();
  await api.call('POST', '/api/auth/password-reset/request', { email: user.email });
  const late = linkToken(await latestMail(user.email, { after: asked - 1, subject: 'Reset your Hirex password' }), 'reset');
  await api.db.collection('authTokens').updateMany({ userId: user._id, purpose: 'reset_password', usedAt: null }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await api.call('POST', '/api/auth/password-reset/confirm', { token: late, password: 'expired-pass' })).status, 400);
});

test('reset requests are limited per email without revealing it', dbTest, async () => {
  const user = await api.candidate({ passwordHash: await hashPassword('pw-123456') });
  const replies = [];
  for (let i = 0; i < 6; i++) replies.push(await api.call('POST', '/api/auth/password-reset/request', { email: user.email }));
  assert.ok(replies.every((r) => r.status === 200 && r.body.ok));
  assert.ok(await api.db.collection('authTokens').countDocuments({ userId: user._id, purpose: 'reset_password' }) <= 3);
});

// ------------------------------------------------------------------------------- SSO

async function ssoOrg(extra = {}) {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const domain = `college${String(org._id).slice(-6)}.edu`;
  const put = await api.call('PUT', '/api/org/sso', { enabled: true, issuer: ISSUER, clientId: CLIENT_ID, clientSecret: 'idp-secret', domains: [domain], jitProvisioning: true, ...extra }, rec);
  assert.equal(put.status, 200, JSON.stringify(put.body));
  return { org, rec, domain };
}

/** Runs the redirect dance; `claims` overrides what the provider asserts. Returns the final redirect's params. */
async function ssoSignIn(email, claims = {}, { token } = {}) {
  const start = await fetch(`${api.base}/api/auth/sso/start?email=${encodeURIComponent(email)}`, { redirect: 'manual' });
  const auth = new URL(start.headers.get('location'));
  if (!auth.href.startsWith(ISSUER)) return Object.fromEntries(auth.searchParams);
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  const code = crypto.randomBytes(8).toString('hex');
  const now = Math.floor(Date.now() / 1000);
  issued.set(code, { token, claims: { iss: ISSUER, aud: CLIENT_ID, sub: `sub-${email}`, email, email_verified: true, name: 'Dr. Rao', iat: now, exp: now + 300, nonce: auth.searchParams.get('nonce'), ...claims } });
  const cb = await fetch(`${api.base}/api/auth/sso/callback?code=${code}&state=${auth.searchParams.get('state')}`, { redirect: 'manual' });
  const out = new URL(cb.headers.get('location'));
  return { ...Object.fromEntries(out.searchParams), state: auth.searchParams.get('state'), code };
}

test('a recruiter signs in through their institution\'s provider; JIT provisioning is audited and tenant-scoped', dbTest, async () => {
  const { org, rec, domain } = await ssoOrg();
  assert.equal((await api.call('GET', `/api/auth/sso/discover?email=someone@${domain}`)).body.sso, true);
  assert.equal((await api.call('GET', '/api/auth/sso/discover?email=someone@gmail.com')).body.sso, false);

  const r = await ssoSignIn(`new.recruiter@${domain}`);
  assert.ok(r.sso_code, JSON.stringify(r));
  const ex = await api.call('POST', '/api/auth/sso/exchange', { code: r.sso_code });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.user.role, 'recruiter');
  assert.equal(ex.body.user.orgId, String(org._id));
  assert.equal((await api.call('POST', '/api/auth/sso/exchange', { code: r.sso_code })).status, 400, 'the hand-off code works once');
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, ex.body.token)).status, 200);

  const trail = (await api.call('GET', '/api/admin/audit', undefined, rec)).body.events.map((e) => e.action);
  assert.ok(trail.includes('recruiter.sso_provision') && trail.includes('org.sso_change'));
  const settings = await api.call('GET', '/api/org/sso', undefined, rec);
  assert.equal(settings.body.sso.hasClientSecret, true);
  assert.equal(JSON.stringify(settings.body).includes('idp-secret'), false, 'the client secret is never sent back');

  // the same state cannot be replayed
  const replay = await fetch(`${api.base}/api/auth/sso/callback?code=${r.code}&state=${r.state}`, { redirect: 'manual' });
  assert.equal(new URL(replay.headers.get('location')).searchParams.get('sso_error'), 'expired');
});

test('bad tokens are refused: issuer, audience, expiry, nonce, signature and unverified email', dbTest, async () => {
  const { domain } = await ssoOrg();
  const now = Math.floor(Date.now() / 1000);
  for (const [why, claims] of [
    ['issuer', { iss: 'https://evil.test' }],
    ['audience', { aud: 'someone-else' }],
    ['expired', { exp: now - 3600 }],
    ['nonce', { nonce: 'not-the-one' }],
    ['unverified email', { email_verified: false }],
  ]) {
    const r = await ssoSignIn(`x.${why.replace(/\s/g, '')}@${domain}`, claims);
    assert.ok(r.sso_error, why);
  }
  const forged = await ssoSignIn(`forged@${domain}`, {}, { token: sign({ iss: ISSUER, aud: CLIENT_ID, sub: 's', email: `forged@${domain}`, email_verified: true, exp: now + 300 }, strangerKey) });
  assert.equal(forged.sso_error, 'invalid_token');
  assert.equal(await api.db.collection('users').countDocuments({ email: `forged@${domain}` }), 0);
});

test('accounts are never linked across institutions; removed recruiters stay out; password login can be turned off', dbTest, async () => {
  const a = await ssoOrg();
  const other = await api.org();
  // a recruiter of another institution whose email happens to be in this domain
  const stranger = await api.recruiter(other, { email: `dual@${a.domain}` });
  assert.equal((await ssoSignIn(stranger.email)).sso_error, 'account_conflict');
  const cand = await api.candidate({ email: `student@${a.domain}` });
  assert.equal((await ssoSignIn(cand.email)).sso_error, 'account_conflict', 'a candidate account is not turned into a recruiter');

  const r = await ssoSignIn(`leaving@${a.domain}`);
  const { body: { user } } = await api.call('POST', '/api/auth/sso/exchange', { code: r.sso_code });
  assert.equal((await api.call('DELETE', `/api/org/recruiters/${user.id}`, undefined, a.rec)).status, 200);
  assert.equal((await ssoSignIn(`leaving@${a.domain}`)).sso_error, 'account_removed');

  const b = await ssoOrg({ jitProvisioning: false, passwordLogin: 'disabled' });
  assert.equal((await ssoSignIn(`unknown@${b.domain}`)).sso_error, 'not_provisioned');
  const pw = await api.recruiter(b.org, { email: `pw@${b.domain}`, passwordHash: await hashPassword('password123') });
  const login = await api.call('POST', '/api/auth/recruiter-login', { id: pw.email, password: 'password123' });
  assert.equal(login.status, 403);
  assert.equal(login.body.error, 'sso_required');
  const linked = await ssoSignIn(pw.email);
  assert.ok(linked.sso_code, 'an existing recruiter of the same institution is linked by verified email');

  // a domain belongs to one institution only
  const c = await api.recruiter(await api.org());
  assert.equal((await api.call('PUT', '/api/org/sso', { enabled: true, issuer: ISSUER, clientId: 'x', clientSecret: 'y', domains: [a.domain] }, c)).status, 409);
});

test('ID token verification rejects tampering', () => {
  const now = Math.floor(Date.now() / 1000);
  const good = sign({ iss: ISSUER, aud: CLIENT_ID, sub: 's', nonce: 'n', exp: now + 60 });
  assert.equal(verifyIdToken(good, { issuer: ISSUER, clientId: CLIENT_ID, nonce: 'n', jwks: { keys: [jwk] } }).sub, 's');
  const [h, , sig] = good.split('.');
  const tampered = `${h}.${Buffer.from(JSON.stringify({ iss: ISSUER, aud: CLIENT_ID, sub: 'admin', nonce: 'n', exp: now + 60 })).toString('base64url')}.${sig}`;
  assert.throws(() => verifyIdToken(tampered, { issuer: ISSUER, clientId: CLIENT_ID, nonce: 'n', jwks: { keys: [jwk] } }), /bad signature/);
  const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${good.split('.')[1]}.`;
  assert.throws(() => verifyIdToken(none, { issuer: ISSUER, clientId: CLIENT_ID, nonce: 'n', jwks: { keys: [jwk] } }), /unsupported algorithm/);
});
