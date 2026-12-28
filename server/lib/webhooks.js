// Outbound webhooks: signed, retried, logged, replayable. See docs/INTEGRATIONS.md.
// Each event has a stable id (Hirex-Event-Id), so a receiver can drop duplicates; a delivery is never created
// twice for the same endpoint and event. Payloads carry status summaries only: no answers, keys or face data.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { log } from './logger.js';

export const EVENTS = {
  'exam.completed': 'A candidate\'s scheduled-exam attempt was submitted and marked',
  'review.completed': 'A reviewer resolved a candidate\'s review request',
  'candidate.status_changed': 'A candidate started or finished a scheduled exam',
};
export const MAX_ATTEMPTS = 8;
const ROTATION_GRACE_MS = 24 * 3600_000;
export const newSecret = () => `whsec_${crypto.randomBytes(24).toString('base64url')}`;

/** Hirex-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">[,v1=<previous secret's signature>] */
export function signatureHeader(secrets, body, t = Math.floor(Date.now() / 1000)) {
  return [`t=${t}`, ...secrets.filter(Boolean).map((s) => `v1=${crypto.createHmac('sha256', s).update(`${t}.${body}`).digest('hex')}`)].join(',');
}

/** What a receiver does: true when a v1 signature matches and the timestamp is recent. */
export function verifySignature(header, body, secret, { toleranceSec = 300, now = Date.now() } = {}) {
  const items = String(header ?? '').split(',').map((p) => p.split('='));
  const t = Number(items.find(([k]) => k === 't')?.[1]);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return items.filter(([k]) => k === 'v1').some(([, v]) => v?.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected)));
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|172\.(1[6-9]|2\d|3[01])\.)/i;
/** Webhook URLs must be https and must not point at this network (set WEBHOOK_ALLOW_PRIVATE=on for local testing). */
export function webhookUrlProblem(value, env = process.env) {
  let url;
  try { url = new URL(String(value)); } catch { return 'Enter a full URL, e.g. https://ats.example.com/hooks/hirex.'; }
  if (url.protocol !== 'https:' && env.WEBHOOK_ALLOW_PRIVATE !== 'on') return 'Webhook URLs must use https.';
  if (url.username || url.password) return 'Do not put credentials in the URL; verify the signature instead.';
  if (PRIVATE_HOST.test(url.hostname) && env.WEBHOOK_ALLOW_PRIVATE !== 'on') return 'That address is on a private network.';
  return null;
}

let indexed = null;
export function ensureWebhookIndexes(db) {
  indexed ??= Promise.all([
    db.collection('webhookDeliveries').createIndex({ endpointId: 1, eventId: 1 }, { unique: true }),
    db.collection('webhookDeliveries').createIndex({ status: 1, nextAttemptAt: 1 }),
    db.collection('webhookDeliveries').createIndex({ endpointId: 1, createdAt: -1 }),
    db.collection('webhookEndpoints').createIndex({ orgId: 1, active: 1 }),
  ]).catch((err) => { indexed = null; throw err; });
  return indexed;
}

/** Signs with the current secret, plus the previous one for a day after a rotation. */
const secretsOf = (ep, now = Date.now()) => [ep.secret, ep.previousSecret && ep.previousSecretUntil && new Date(ep.previousSecretUntil).getTime() > now ? ep.previousSecret : null];

export async function attemptDelivery(db, delivery, { now = new Date() } = {}) {
  const ep = await db.collection('webhookEndpoints').findOne({ _id: delivery.endpointId });
  if (!ep || !ep.active) {
    await db.collection('webhookDeliveries').updateOne({ _id: delivery._id }, { $set: { status: 'failed', lastError: 'endpoint disabled or removed', nextAttemptAt: null } });
    return 'failed';
  }
  const body = JSON.stringify({ id: delivery.eventId, type: delivery.event, createdAt: delivery.eventAt, apiVersion: 'v1', data: delivery.payload });
  let status = 0;
  let error = null;
  try {
    const res = await fetch(ep.url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/json', 'user-agent': 'Hirex-Webhooks/1',
        'hirex-event': delivery.event, 'hirex-event-id': delivery.eventId, 'hirex-delivery': String(delivery._id),
        'hirex-signature': signatureHeader(secretsOf(ep, now.getTime()), body),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    status = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (err) {
    error = String(err?.message ?? err).slice(0, 200);
  }
  const attempts = (delivery.attempts ?? 0) + 1;
  const ok = status >= 200 && status < 300;
  const giveUp = !ok && attempts >= MAX_ATTEMPTS;
  await db.collection('webhookDeliveries').updateOne({ _id: delivery._id }, {
    $set: {
      status: ok ? 'delivered' : giveUp ? 'failed' : 'retrying', attempts, lastStatus: status || null, lastError: ok ? null : error, lastAttemptAt: now,
      deliveredAt: ok ? now : null, nextAttemptAt: ok || giveUp ? null : new Date(now.getTime() + 30_000 * 2 ** (attempts - 1)),
    },
  });
  return ok ? 'delivered' : giveUp ? 'failed' : 'retrying';
}

/**
 * Queues one event for every active endpoint of the organization that subscribes to it, and tries to deliver
 * in the background. `eventId` must be stable for the same real-world event.
 */
export async function emitEvent(db, orgId, event, payload, eventId) {
  if (!orgId || !EVENTS[event]) return 0;
  try {
    await ensureWebhookIndexes(db);
    const endpoints = await db.collection('webhookEndpoints').find({ orgId: new ObjectId(String(orgId)), active: true, events: event }).project({ _id: 1 }).toArray();
    let queued = 0;
    const now = new Date();
    for (const ep of endpoints) {
      const doc = { _id: new ObjectId(), endpointId: ep._id, orgId: new ObjectId(String(orgId)), event, eventId, eventAt: now, payload, status: 'pending', attempts: 0, nextAttemptAt: now, createdAt: now };
      try {
        await db.collection('webhookDeliveries').insertOne(doc);
        queued++;
        void attemptDelivery(db, doc).catch((err) => log.warn('webhook delivery failed', { error: err.message }));
      } catch (err) {
        if (err?.code !== 11000) throw err; // the same event for the same endpoint is already queued
      }
    }
    return queued;
  } catch (err) {
    log.warn('webhook emit failed', { event, error: err.message });
    return 0;
  }
}

/** Retries due deliveries (called from the scheduler tick). */
export async function drainWebhooks(db, { budgetMs = 10_000, now = new Date() } = {}) {
  const started = Date.now();
  const due = await db.collection('webhookDeliveries').find({ status: { $in: ['pending', 'retrying'] }, nextAttemptAt: { $lte: now } }).sort({ nextAttemptAt: 1 }).limit(50).toArray();
  let delivered = 0;
  for (const d of due) {
    if (Date.now() - started > budgetMs) break;
    if ((await attemptDelivery(db, d, { now })) === 'delivered') delivered++;
  }
  return delivered;
}

export const endpointDto = (ep) => ({
  id: String(ep._id), url: ep.url, events: ep.events, active: ep.active, createdAt: ep.createdAt,
  rotatedAt: ep.rotatedAt ?? null, previousSecretUntil: ep.previousSecretUntil ?? null,
});
export const deliveryDto = (d) => ({
  id: String(d._id), event: d.event, eventId: d.eventId, status: d.status, attempts: d.attempts, lastStatus: d.lastStatus ?? null,
  lastError: d.lastError ?? null, createdAt: d.createdAt, lastAttemptAt: d.lastAttemptAt ?? null, deliveredAt: d.deliveredAt ?? null, replayOf: d.replayOf ? String(d.replayOf) : null,
});
export { ROTATION_GRACE_MS };
