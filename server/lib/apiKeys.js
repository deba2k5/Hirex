// Organization API keys for integrations (the ATS API and the MCP server).
// A key is shown once at creation; only its SHA-256 hash is stored. Every key belongs to one organization and
// carries least-privilege scopes. The organization always comes from the key (or the recruiter's session),
// never from a request parameter.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { recruiterScope } from './orgs.js';

export const SCOPES = {
  'exams:read': 'List scheduled exams with their schedule and progress counts',
  'results:read': 'Candidate rosters with attempt status, score and integrity summary',
  'drafts:write': 'Prepare unpublished exam drafts (MCP, with confirmation)',
};
const hash = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

let indexed = null;
const ensureIndexes = (db) => (indexed ??= Promise.all([
  db.collection('apiKeys').createIndex({ keyHash: 1 }, { unique: true }),
  db.collection('apiKeys').createIndex({ orgId: 1, createdAt: -1 }),
]).catch((err) => { indexed = null; throw err; }));

export async function createApiKey(db, { orgId, name, scopes, createdBy }) {
  await ensureIndexes(db);
  const raw = `hx_${crypto.randomBytes(6).toString('hex')}_${crypto.randomBytes(24).toString('base64url')}`;
  const doc = {
    _id: new ObjectId(), orgId, name, scopes, prefix: raw.slice(0, 15), keyHash: hash(raw), createdBy, createdAt: new Date(), lastUsedAt: null, revokedAt: null,
  };
  await db.collection('apiKeys').insertOne(doc);
  return { raw, doc };
}

export const keyDto = (k) => ({
  id: String(k._id), name: k.name, prefix: k.prefix, scopes: k.scopes, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, revokedAt: k.revokedAt ?? null,
});

const lastUse = new Map();
/** Looks up an active key by its raw value. */
export async function findKey(db, raw) {
  if (typeof raw !== 'string' || !raw.startsWith('hx_') || raw.length > 200) return null;
  const key = await db.collection('apiKeys').findOne({ keyHash: hash(raw), revokedAt: null });
  if (key && Date.now() - (lastUse.get(String(key._id)) ?? 0) > 60_000) {
    lastUse.set(String(key._id), Date.now());
    void db.collection('apiKeys').updateOne({ _id: key._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return key;
}

/**
 * Authenticates an integration request: an organization API key (Authorization: Bearer hx_…) or a recruiter's
 * own session token. Sets req.integration = { kind, orgId, scopes, actorId } and req.orgId for the scope helpers.
 */
export function integrationAuth(getDbFn) {
  const checkRecruiter = recruiterScope(getDbFn);
  return async (req, res, next) => {
    const header = String(req.headers.authorization ?? '');
    const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!raw) return res.status(401).json({ error: 'unauthorized', detail: 'Send an API key or a recruiter session as a Bearer token.' });
    try {
      const db = await getDbFn();
      if (raw.startsWith('hx_')) {
        const key = await findKey(db, raw);
        if (!key) return res.status(401).json({ error: 'unauthorized', detail: 'Unknown or revoked API key.' });
        const org = await db.collection('organizations').findOne({ _id: key.orgId }, { projection: { validUntil: 1 } });
        if (!org || !(org.validUntil && new Date(org.validUntil) > new Date())) return res.status(403).json({ error: 'licence_expired' });
        req.integration = { kind: 'key', keyId: key._id, orgId: String(key.orgId), scopes: key.scopes, actorId: key.createdBy ? String(key.createdBy) : null };
        req.orgId = String(key.orgId);
        req.role = 'recruiter';
        req.userId = key.createdBy ? String(key.createdBy) : null;
        return next();
      }
      const payload = jwt.verify(raw, process.env.JWT_SECRET);
      if (payload.role !== 'recruiter') return res.status(403).json({ error: 'forbidden', detail: 'Only recruiters can use integrations.' });
      Object.assign(req, { userId: payload.sub, role: payload.role, orgId: payload.org ?? null });
      req.integration = { kind: 'recruiter', orgId: req.orgId, scopes: Object.keys(SCOPES), actorId: payload.sub };
      // a removed recruiter or an expired licence is refused exactly as in the console
      return checkRecruiter(req, res, next);
    } catch {
      return res.status(401).json({ error: 'unauthorized' });
    }
  };
}

export const hasScope = (req, scope) => Boolean(req.integration?.scopes?.includes(scope));
export const requireScope = (scope) => (req, res, next) => (hasScope(req, scope) ? next() : res.status(403).json({ error: 'insufficient_scope', detail: `This key needs the "${scope}" scope.` }));
