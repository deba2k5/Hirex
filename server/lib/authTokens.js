// Single-use tokens for email verification, password reset and SSO hand-off.
// Only a SHA-256 hash is stored; the raw token exists in the link or redirect alone. Tokens expire and are
// consumed atomically, so a token works once even when two requests race.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';

export const TTL = { verify_email: 24 * 3600_000, reset_password: 30 * 60_000, sso_login: 2 * 60_000, auth0_login: 2 * 60_000 };
const hash = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex');

let indexed = null;
export function ensureTokenIndexes(db) {
  indexed ??= Promise.all([
    db.collection('authTokens').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('authTokens').createIndex({ userId: 1, purpose: 1, createdAt: -1 }),
    // expired tokens are removed by MongoDB a day after they lapse
    db.collection('authTokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 86_400 }),
  ]).catch((err) => { indexed = null; throw err; });
  return indexed;
}

/** Creates a token and returns the raw value (32 random bytes, base64url). */
export async function createToken(db, userId, purpose, { ttlMs = TTL[purpose], data = null } = {}) {
  await ensureTokenIndexes(db);
  const raw = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  await db.collection('authTokens').insertOne({
    _id: new ObjectId(), userId: new ObjectId(String(userId)), purpose, tokenHash: hash(raw), data, createdAt: now, expiresAt: new Date(now.getTime() + ttlMs), usedAt: null,
  });
  return raw;
}

/** Marks a valid token used and returns it, or null when it is unknown, expired, used or for another purpose. */
export async function consumeToken(db, raw, purpose) {
  if (typeof raw !== 'string' || raw.length < 20 || raw.length > 200) return null;
  const now = new Date();
  const r = await db.collection('authTokens').findOneAndUpdate(
    { tokenHash: hash(raw), purpose, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: 'after' },
  );
  const doc = r?.value !== undefined ? r.value : r;
  return doc?._id ? doc : null;
}

/** Retires every unused token of a purpose for a user (e.g. older reset links once the password changed). */
export const revokeTokens = (db, userId, purpose) =>
  db.collection('authTokens').updateMany({ userId: new ObjectId(String(userId)), purpose, usedAt: null }, { $set: { usedAt: new Date(), revoked: true } });

export const recentTokens = (db, userId, purpose, sinceMs) =>
  db.collection('authTokens').countDocuments({ userId: new ObjectId(String(userId)), purpose, createdAt: { $gt: new Date(Date.now() - sinceMs) } });

/** A small in-memory limiter per key (IP or email): at most `max` hits per window. */
const buckets = new Map();
export function rateLimited(key, max, windowMs, now = Date.now()) {
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 50_000) buckets.clear();
  return hits.length > max;
}
