// Password hashing with Node's scrypt, which runs on the libuv thread pool instead of blocking the event loop
// (bcryptjs is pure JavaScript: a burst of logins would stall every other request on the replica).
// Older bcrypt hashes still verify, and are upgraded to scrypt on the next successful login.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';

const scrypt = promisify(crypto.scrypt);
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** @returns {Promise<{ ok: boolean, upgrade: boolean }>} upgrade = the stored hash is legacy and should be replaced */
export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored) return { ok: false, upgrade: false };
  if (stored.startsWith('$2')) return { ok: await bcrypt.compare(password, stored), upgrade: true };
  const [scheme, n, r, p, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return { ok: false, upgrade: false };
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return { ok: key.length === expected.length && crypto.timingSafeEqual(key, expected), upgrade: Number(n) < N };
}
