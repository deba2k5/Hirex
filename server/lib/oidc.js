// OpenID Connect for institution recruiters: discovery, PKCE, code exchange and ID token verification.
// Only node:crypto is used. Tokens are accepted only when the signature, issuer, audience, expiry and nonce
// all check out.
import crypto from 'node:crypto';

const cache = new Map();
async function cachedJson(url, ttlMs) {
  const hit = cache.get(url);
  if (hit && hit.until > Date.now()) return hit.value;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const value = await res.json();
  cache.set(url, { value, until: Date.now() + ttlMs });
  return value;
}
export const clearOidcCache = () => cache.clear();

export const normalizeIssuer = (issuer) => String(issuer ?? '').trim().replace(/\/+$/, '');

export async function discover(issuer) {
  const iss = normalizeIssuer(issuer);
  const doc = await cachedJson(`${iss}/.well-known/openid-configuration`, 3600_000);
  if (normalizeIssuer(doc.issuer) !== iss) throw new Error('The provider\'s discovery document names a different issuer.');
  for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) if (typeof doc[k] !== 'string') throw new Error(`Discovery document has no ${k}.`);
  return doc;
}

export function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

const b64json = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
const ALGS = { RS256: { hash: 'sha256' }, ES256: { hash: 'sha256', dsa: 'ieee-p1363' } };

/**
 * Verifies an ID token and returns its claims. Throws with a short reason when anything is off.
 * @param {{ issuer: string, clientId: string, nonce: string, jwks: { keys: object[] }, now?: number }} o
 */
export function verifyIdToken(idToken, { issuer, clientId, nonce, jwks, now = Date.now() }) {
  const parts = String(idToken ?? '').split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const header = b64json(parts[0]);
  const claims = b64json(parts[1]);
  const alg = ALGS[header.alg];
  if (!alg) throw new Error(`unsupported algorithm ${header.alg}`);
  const jwk = (jwks?.keys ?? []).find((k) => (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
  if (!jwk) throw new Error('no matching signing key');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify(alg.hash, Buffer.from(`${parts[0]}.${parts[1]}`), alg.dsa ? { key, dsaEncoding: alg.dsa } : key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('bad signature');
  if (normalizeIssuer(claims.iss) !== normalizeIssuer(issuer)) throw new Error('wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new Error('wrong audience');
  if (aud.length > 1 && claims.azp !== clientId) throw new Error('wrong authorized party');
  const skew = 60;
  const t = Math.floor(now / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + skew < t) throw new Error('token expired');
  if (typeof claims.iat === 'number' && claims.iat - skew > t) throw new Error('token issued in the future');
  if (!nonce || claims.nonce !== nonce) throw new Error('nonce mismatch');
  if (!claims.sub) throw new Error('no subject');
  return claims;
}

/** Exchanges an authorization code for tokens (client_secret_post with PKCE). */
export async function exchangeCode({ tokenEndpoint, code, redirectUri, clientId, clientSecret, verifier }) {
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret, code_verifier: verifier }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id_token) throw new Error(`token exchange failed (${res.status})`);
  return data;
}

export const jwksFor = (uri) => cachedJson(uri, 600_000);
