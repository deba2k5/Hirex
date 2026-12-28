// Pre-test system check: lets a candidate measure their connection to Hirex before exam day.
//   GET  /api/system-check/ping           latency probe
//   GET  /api/system-check/download?kb=   up to 1 MB of random bytes, never cached
//   POST /api/system-check/upload         accepts up to 1 MB and reports how much arrived
// No login: it runs before sign-in too. Sizes are capped and each address is rate-limited.
import express from 'express';
import crypto from 'node:crypto';
import { rateLimited } from '../lib/authTokens.js';

export const systemCheckRoutes = express.Router();
const MAX_KB = 1024;
const limited = (req, res) => {
  if (!rateLimited(`syscheck:${req.ip}`, 60, 600_000)) return false;
  res.status(429).json({ error: 'rate_limited', detail: 'Too many checks. Try again in a few minutes.' });
  return true;
};
const noStore = (res) => res.set('cache-control', 'no-store, max-age=0');

systemCheckRoutes.get('/ping', (_req, res) => {
  noStore(res);
  res.json({ ok: true, t: Date.now() });
});

systemCheckRoutes.get('/download', (req, res) => {
  if (limited(req, res)) return;
  const kb = Math.min(MAX_KB, Math.max(16, Number.parseInt(String(req.query.kb ?? '512'), 10) || 512));
  noStore(res);
  res.set('content-type', 'application/octet-stream');
  res.send(crypto.randomBytes(kb * 1024));
});

systemCheckRoutes.post('/upload', express.raw({ type: '*/*', limit: `${MAX_KB}kb` }), (req, res) => {
  if (limited(req, res)) return;
  noStore(res);
  res.json({ ok: true, bytes: Buffer.isBuffer(req.body) ? req.body.length : 0 });
});
