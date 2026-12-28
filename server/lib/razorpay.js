// Razorpay: plans, orders, signature checks and granting Hirex Pro.
// Keys come from the environment only (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET, optional RAZORPAY_WEBHOOK_SECRET).
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { log } from './logger.js';
import { ENTERPRISE_PLANS, addPaidTime, applyEnterprise } from './orgs.js';

const API = 'https://api.razorpay.com/v1';

/** What a student can buy. Amounts are in paise (₹1 = 100). */
export const PLANS = {
  pro_month: { id: 'pro_month', name: 'Pro · 1 month', amount: 19900, days: 30, blurb: 'For a focused month of practice before a drive.' },
  pro_season: { id: 'pro_season', name: 'Pro · Placement season', amount: 59900, days: 182, blurb: 'Six months: the whole placement season.', best: true },
  pro_year: { id: 'pro_year', name: 'Pro · 1 year', amount: 99900, days: 365, blurb: 'A full year, from internships to final placements.' },
};
export const PRO_PERKS = [
  'Unlimited retakes of all six sections',
  'Unlimited AI voice interviews from your CV',
  'Every report and AI feedback kept in your history',
];

export function razorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const secret = process.env.RAZORPAY_KEY_SECRET || '';
  return {
    enabled: Boolean(keyId && secret),
    keyId,
    live: keyId.startsWith('rzp_live_'),
    webhook: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    enforce: process.env.BILLING_ENFORCE === 'on',
  };
}

async function rz(method, path, body) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch(API + path, {
    method,
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.description || `Razorpay ${res.status}`);
    err.status = res.status; err.code = data?.error?.code;
    throw err;
  }
  return data;
}

export const createOrder = (amount, receipt, notes) => rz('POST', '/orders', { amount, currency: 'INR', receipt, notes });
export const fetchPayment = (id) => rz('GET', `/payments/${encodeURIComponent(id)}`);
export const capturePayment = (id, amount) => rz('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: 'INR' });
export const createRefund = (paymentId, amount, notes) => rz('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, speed: 'normal', notes });
export const listRefunds = (paymentId) => rz('GET', `/payments/${encodeURIComponent(paymentId)}/refunds`);

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'utf8'); const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
/** Checkout handler signature: HMAC-SHA256(order_id|payment_id, key secret). */
export function checkoutSignatureOk(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '').update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}
/** Webhook signature: HMAC-SHA256(raw body, webhook secret). */
export function webhookSignatureOk(rawBody, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

export function proStatus(user) {
  const until = user?.proUntil ? new Date(user.proUntil) : null;
  return { active: Boolean(until && until > new Date()), until: until ? until.toISOString() : null };
}

export async function ensureBillingIndexes(db) {
  await Promise.all([
    db.collection('payments').createIndex({ orderId: 1 }, { unique: true }),
    db.collection('payments').createIndex({ userId: 1, createdAt: -1 }),
    db.collection('payments').createIndex({ status: 1, createdAt: -1 }),
    db.collection('payments').createIndex({ orgId: 1, paidAt: -1 }, { sparse: true }),
    db.collection('organizations').createIndex({ joinCode: 1 }, { unique: true }),
    db.collection('users').createIndex({ orgId: 1, role: 1 }, { sparse: true }),
  ]).catch((err) => log.warn('billing index', { err: err.message }));
}

/**
 * Confirms a payment with Razorpay (captured, right order, right amount), grants what was bought, then marks it paid.
 * The grant comes first and is remembered per order, so a settlement that stops half-way is finished by the next
 * attempt, and the checkout callback and the webhook together still grant it once.
 */
export async function settleOrder(db, orderId, paymentId, source) {
  const pay = await db.collection('payments').findOne({ orderId });
  if (!pay) return { ok: false, error: 'unknown_order' };
  if (pay.status === 'paid') return { ok: true, already: true, payment: pay };

  let p = await fetchPayment(paymentId);
  if (p.order_id !== orderId) return { ok: false, error: 'order_mismatch' };
  if (p.amount !== pay.amount || p.currency !== pay.currency) return { ok: false, error: 'amount_mismatch' };
  if (p.status === 'authorized') p = await capturePayment(paymentId, pay.amount); // accounts without auto-capture
  if (p.status !== 'captured') return { ok: false, error: `payment_${p.status}` };

  let org;
  let proUntil;
  if (pay.kind === 'enterprise') {
    org = await applyEnterprise(db, pay);
  } else {
    const plan = PLANS[pay.planId];
    const users = db.collection('users');
    await users.updateOne({ _id: pay.userId, appliedOrders: { $ne: orderId } }, addPaidTime('proUntil', plan.days, orderId, { proPlan: plan.id }));
    const user = await users.findOne({ _id: pay.userId }, { projection: { proUntil: 1 } });
    if (!user) log.error('payment captured for a deleted account', { orderId, paymentId });
    proUntil = user?.proUntil;
  }

  const marked = await db.collection('payments').updateOne(
    { _id: pay._id, status: { $ne: 'paid' } },
    {
      $set: { status: 'paid', paymentId, method: p.method ?? null, paidAt: new Date(), settledBy: source, ...(org ? { orgId: org._id } : {}) },
      $unset: { 'pendingOrg.passwordHash': '' },
    },
  );
  const already = marked.matchedCount === 0;
  if (!already) log.info('payment settled', { orderId, planId: pay.planId, ...(org ? { orgId: String(org._id) } : {}), source });
  return { ok: true, already, org, proUntil, payment: { ...pay, status: 'paid', paymentId } };
}

export const planName = (id) => PLANS[id]?.name ?? ENTERPRISE_PLANS[id]?.name ?? id;
export const toObjectId = (v) => { try { return new ObjectId(String(v)); } catch { return null; } };
