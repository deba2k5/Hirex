// Integrations. See docs/INTEGRATIONS.md.
//   /api/integrations   (recruiter console)  API keys and webhook endpoints of the recruiter's institution
//   /api/v1             (API key)            versioned, read-only ATS API
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { recruiterScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';
import { SCOPES, createApiKey, integrationAuth, keyDto, requireScope } from '../lib/apiKeys.js';
import { candidateStatus, examCandidates, examProgress, findExam, listExams } from '../lib/integrationData.js';
import {
  EVENTS, ROTATION_GRACE_MS, attemptDelivery, deliveryDto, endpointDto, ensureWebhookIndexes, newSecret, webhookUrlProblem,
} from '../lib/webhooks.js';

const oid = (v) => (v && /^[a-f\d]{24}$/i.test(String(v)) ? new ObjectId(String(v)) : null);

// =========================================================================== console: keys and webhooks

export const integrationAdmin = express.Router();
integrationAdmin.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));
// keys and webhooks belong to an institution; the platform admin has none of its own
integrationAdmin.use((req, res, next) => (req.orgId ? next() : res.status(400).json({ error: 'invalid_input', detail: 'Integrations are set up per institution.' })));
const orgOf = (req) => new ObjectId(req.orgId);

integrationAdmin.get('/', asyncHandler(async (req, res) => {
  const db = await getDb();
  const [keys, endpoints] = await Promise.all([
    db.collection('apiKeys').find({ orgId: orgOf(req) }).sort({ createdAt: -1 }).toArray(),
    db.collection('webhookEndpoints').find({ orgId: orgOf(req) }).sort({ createdAt: -1 }).toArray(),
  ]);
  res.json({ scopes: SCOPES, events: EVENTS, keys: keys.map(keyDto), webhooks: endpoints.map(endpointDto) });
}));

integrationAdmin.post('/keys', asyncHandler(async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  const scopes = [...new Set(Array.isArray(req.body?.scopes) ? req.body.scopes : [])].filter((s) => SCOPES[s]);
  if (name.length < 2) return res.status(400).json({ error: 'invalid_input', detail: 'Name the key after what uses it, e.g. "ATS sync".' });
  if (!scopes.length) return res.status(400).json({ error: 'invalid_input', detail: 'Choose at least one permission.' });
  const db = await getDb();
  if (await db.collection('apiKeys').countDocuments({ orgId: orgOf(req), revokedAt: null }) >= 20) return res.status(409).json({ error: 'too_many_keys', detail: 'Revoke an unused key first (20 active keys at most).' });
  const { raw, doc } = await createApiKey(db, { orgId: orgOf(req), name, scopes, createdBy: new ObjectId(req.userId) });
  await recordAudit(db, req, { action: 'integration.key_create', target: { type: 'api_key', id: doc._id, label: `${name} (${doc.prefix}…)` }, after: { scopes } });
  // the only time the key is ever shown
  res.status(201).json({ key: keyDto(doc), secret: raw });
}));

integrationAdmin.delete('/keys/:id', asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const r = await db.collection('apiKeys').findOneAndUpdate({ _id: id, orgId: orgOf(req), revokedAt: null }, { $set: { revokedAt: new Date(), revokedBy: new ObjectId(req.userId) } });
  const key = r?.value !== undefined ? r.value : r;
  if (!key?._id) return res.status(404).json({ error: 'not_found' });
  await recordAudit(db, req, { action: 'integration.key_revoke', target: { type: 'api_key', id, label: `${key.name} (${key.prefix}…)` } });
  res.json({ ok: true });
}));

const readEvents = (v) => [...new Set(Array.isArray(v) ? v : [])].filter((e) => EVENTS[e]);

integrationAdmin.post('/webhooks', asyncHandler(async (req, res) => {
  const problem = webhookUrlProblem(req.body?.url);
  if (problem) return res.status(400).json({ error: 'invalid_input', detail: problem });
  const events = readEvents(req.body?.events);
  if (!events.length) return res.status(400).json({ error: 'invalid_input', detail: 'Choose at least one event.' });
  const db = await getDb();
  await ensureWebhookIndexes(db);
  if (await db.collection('webhookEndpoints').countDocuments({ orgId: orgOf(req) }) >= 10) return res.status(409).json({ error: 'too_many_webhooks', detail: 'An institution can have 10 webhook endpoints.' });
  const doc = { _id: new ObjectId(), orgId: orgOf(req), url: String(req.body.url).trim(), events, secret: newSecret(), active: true, createdBy: new ObjectId(req.userId), createdAt: new Date() };
  await db.collection('webhookEndpoints').insertOne(doc);
  await recordAudit(db, req, { action: 'integration.webhook_create', target: { type: 'webhook', id: doc._id, label: doc.url }, after: { events } });
  res.status(201).json({ webhook: endpointDto(doc), secret: doc.secret });
}));

async function loadEndpoint(req, res, next) {
  const id = oid(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const db = await getDb();
  const ep = await db.collection('webhookEndpoints').findOne({ _id: id, orgId: orgOf(req) });
  if (!ep) return res.status(404).json({ error: 'not_found' });
  Object.assign(req, { db, endpoint: ep });
  next();
}

integrationAdmin.patch('/webhooks/:id', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  const set = {};
  if (req.body?.events !== undefined) {
    set.events = readEvents(req.body.events);
    if (!set.events.length) return res.status(400).json({ error: 'invalid_input', detail: 'Choose at least one event.' });
  }
  if (req.body?.active !== undefined) set.active = req.body.active === true;
  await req.db.collection('webhookEndpoints').updateOne({ _id: req.endpoint._id }, { $set: set });
  await recordAudit(req.db, req, { action: 'integration.webhook_update', target: { type: 'webhook', id: req.endpoint._id, label: req.endpoint.url }, before: { events: req.endpoint.events, active: req.endpoint.active }, after: set });
  res.json({ webhook: endpointDto({ ...req.endpoint, ...set }) });
}));

integrationAdmin.post('/webhooks/:id/rotate', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  const now = new Date();
  const secret = newSecret();
  // deliveries carry both signatures for a day, so the receiver can switch over without dropping events
  await req.db.collection('webhookEndpoints').updateOne({ _id: req.endpoint._id }, {
    $set: { secret, previousSecret: req.endpoint.secret, previousSecretUntil: new Date(now.getTime() + ROTATION_GRACE_MS), rotatedAt: now },
  });
  await recordAudit(req.db, req, { action: 'integration.webhook_rotate', target: { type: 'webhook', id: req.endpoint._id, label: req.endpoint.url } });
  res.json({ secret, previousSecretUntil: new Date(now.getTime() + ROTATION_GRACE_MS) });
}));

integrationAdmin.delete('/webhooks/:id', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  await req.db.collection('webhookEndpoints').deleteOne({ _id: req.endpoint._id });
  await req.db.collection('webhookDeliveries').updateMany({ endpointId: req.endpoint._id, status: { $in: ['pending', 'retrying'] } }, { $set: { status: 'failed', lastError: 'endpoint removed', nextAttemptAt: null } });
  await recordAudit(req.db, req, { action: 'integration.webhook_delete', target: { type: 'webhook', id: req.endpoint._id, label: req.endpoint.url } });
  res.json({ ok: true });
}));

integrationAdmin.get('/webhooks/:id/deliveries', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  const rows = await req.db.collection('webhookDeliveries').find({ endpointId: req.endpoint._id }).sort({ createdAt: -1 }).limit(100).toArray();
  res.json({ deliveries: rows.map(deliveryDto) });
}));

// Send the same event again (same Hirex-Event-Id), e.g. after the receiver was down for longer than the retries.
integrationAdmin.post('/webhooks/:id/deliveries/:deliveryId/replay', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  const did = oid(req.params.deliveryId);
  const d = did ? await req.db.collection('webhookDeliveries').findOne({ _id: did, endpointId: req.endpoint._id }) : null;
  if (!d) return res.status(404).json({ error: 'not_found' });
  await req.db.collection('webhookDeliveries').updateOne({ _id: d._id }, { $set: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), replayedAt: new Date() }, $inc: { replays: 1 } });
  const status = await attemptDelivery(req.db, { ...d, attempts: 0 });
  res.json({ status });
}));

integrationAdmin.post('/webhooks/:id/test', asyncHandler(loadEndpoint), asyncHandler(async (req, res) => {
  const now = new Date();
  const d = { _id: new ObjectId(), endpointId: req.endpoint._id, orgId: orgOf(req), event: 'ping', eventId: `ping:${new ObjectId()}`, eventAt: now, payload: { message: 'Test delivery from Hirex' }, status: 'pending', attempts: 0, nextAttemptAt: now, createdAt: now };
  await req.db.collection('webhookDeliveries').insertOne(d);
  const status = await attemptDelivery(req.db, { ...d, endpointId: req.endpoint._id }, { now });
  // a test is never retried
  await req.db.collection('webhookDeliveries').updateOne({ _id: d._id, status: 'retrying' }, { $set: { status: 'failed', nextAttemptAt: null } });
  res.json({ status: status === 'retrying' ? 'failed' : status });
}));

// =========================================================================== ATS API v1

export const apiV1 = express.Router();
apiV1.use(integrationAuth(getDb));
const notFound = (res) => res.status(404).json({ error: 'not_found' });

apiV1.get('/exams', requireScope('exams:read'), asyncHandler(async (req, res) => {
  res.json(await listExams(await getDb(), req, req.query));
}));

apiV1.get('/exams/:id', requireScope('exams:read'), asyncHandler(async (req, res) => {
  const p = await examProgress(await getDb(), req, req.params.id);
  return p ? res.json(p) : notFound(res);
}));

apiV1.get('/exams/:id/candidates', requireScope('results:read'), asyncHandler(async (req, res) => {
  const r = await examCandidates(await getDb(), req, req.params.id, req.query);
  return r ? res.json(r) : notFound(res);
}));

apiV1.get('/candidates/:id', requireScope('results:read'), asyncHandler(async (req, res) => {
  const r = await candidateStatus(await getDb(), req, req.params.id);
  return r ? res.json(r) : notFound(res);
}));

export { findExam };
