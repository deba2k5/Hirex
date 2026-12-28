// Refunds and receipts. See docs/PAYMENTS.md ("Receipts and refunds").
// A refund is requested once per idempotency key, only one refund runs per payment at a time, Razorpay's answer
// is checked before anything is recorded, and the payment keeps its full history: nothing is erased.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { PLANS, createRefund, listRefunds, planName } from './razorpay.js';

const DAY = 86_400_000;
export const MIN_REFUND = 100; // ₹1, in paise
const counted = (r) => r.status !== 'failed';

/** Paise refunded so far (pending and processed refunds count; failed ones do not). */
export const refundedAmount = (pay) => (pay.refunds ?? []).filter(counted).reduce((s, r) => s + r.amount, 0);
const statusFor = (pay, refunded) => (refunded <= 0 ? 'paid' : refunded >= pay.amount ? 'refunded' : 'partially_refunded');

/** A stable receipt number, derived from the payment itself, so retries and callbacks can never mint a second one. */
export function receiptNumber(pay) {
  const id = new ObjectId(String(pay._id));
  const d = id.getTimestamp();
  return `HX-${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(id).slice(-8).toUpperCase()}`;
}
export const receiptAvailable = (pay) => ['paid', 'partially_refunded', 'refunded'].includes(pay.status);

/**
 * Takes away the Pro time that a refund paid for, when the admin asks for it. Returns the change, recorded on the refund.
 * Enterprise licences are never changed here: the admin adjusts them deliberately in the Institutions tab.
 */
async function revokeProTime(db, pay, amount, now) {
  const plan = PLANS[pay.planId];
  if (!plan || pay.kind === 'enterprise' || !pay.userId) return { changed: false, reason: pay.kind === 'enterprise' ? 'Enterprise licence left unchanged' : 'No Pro time to change' };
  const user = await db.collection('users').findOne({ _id: pay.userId }, { projection: { proUntil: 1 } });
  const before = user?.proUntil ? new Date(user.proUntil) : null;
  if (!before || before <= now) return { changed: false, reason: 'Pro had already ended', before };
  const days = Math.round(plan.days * (amount / pay.amount));
  const after = new Date(Math.max(now.getTime(), before.getTime() - days * DAY));
  await db.collection('users').updateOne({ _id: pay.userId }, { $set: { proUntil: after } });
  return { changed: true, field: 'proUntil', days, before, after };
}

/**
 * Refunds (part of) a paid payment. Returns { status, body } for the route.
 * @param {{ amount?: number, reason: string, revokeAccess?: boolean, idempotencyKey: string, by: ObjectId|null }} input
 */
export async function refundPayment(db, paymentId, { amount, reason, revokeAccess = false, idempotencyKey, by }, now = new Date()) {
  const pay = await db.collection('payments').findOne({ _id: paymentId });
  if (!pay) return { status: 404, body: { error: 'not_found' } };
  if (!['paid', 'partially_refunded'].includes(pay.status) || !pay.paymentId) return { status: 409, body: { error: 'not_refundable', detail: 'Only paid payments can be refunded.' } };
  const left = pay.amount - refundedAmount(pay);
  const want = amount === undefined || amount === null ? left : Math.round(Number(amount));
  if (!Number.isFinite(want) || want < MIN_REFUND || want > left) return { status: 400, body: { error: 'invalid_input', detail: `Refund between ₹1 and ₹${left / 100}.` } };
  if (typeof reason !== 'string' || reason.trim().length < 5) return { status: 400, body: { error: 'invalid_input', detail: 'Give a reason (at least 5 characters).' } };
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { status: 400, body: { error: 'invalid_input', detail: 'idempotencyKey is required.' } };

  // the same request repeated (double click, retry) returns the first outcome instead of refunding twice
  const requestId = crypto.createHash('sha256').update(`${paymentId}:${idempotencyKey}`).digest('hex');
  try {
    await db.collection('refundRequests').insertOne({ _id: requestId, paymentId, amount: want, reason: reason.trim(), by, status: 'requested', createdAt: now });
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const prior = await db.collection('refundRequests').findOne({ _id: requestId });
    if (prior?.result) return { status: 200, body: { ...prior.result, repeated: true } };
    return { status: 409, body: { error: 'refund_in_progress', detail: 'This refund is already being processed.' } };
  }
  // one refund at a time per payment, so two different requests cannot together refund more than was paid
  const lock = await db.collection('payments').updateOne({ _id: paymentId, refundLock: null }, { $set: { refundLock: now } });
  if (!lock.modifiedCount) {
    await db.collection('refundRequests').deleteOne({ _id: requestId });
    return { status: 409, body: { error: 'refund_in_progress', detail: 'Another refund of this payment is being processed.' } };
  }
  try {
    let refund;
    try {
      refund = await createRefund(pay.paymentId, want, { reason: reason.trim().slice(0, 200), hirex_payment: String(pay._id) });
    } catch (err) {
      await db.collection('refundRequests').updateOne({ _id: requestId }, { $set: { status: 'failed', error: String(err.message).slice(0, 300) } });
      return { status: 502, body: { error: 'payment_provider_error', detail: `Razorpay refused the refund: ${err.message}` } };
    }
    if (refund?.payment_id !== pay.paymentId || refund?.amount !== want || !refund?.id) {
      await db.collection('refundRequests').updateOne({ _id: requestId }, { $set: { status: 'failed', error: 'unexpected provider response' } });
      return { status: 502, body: { error: 'payment_provider_error', detail: 'Razorpay\'s answer did not match the refund; nothing was recorded. Check the Razorpay dashboard.' } };
    }
    const entitlement = revokeAccess ? await revokeProTime(db, pay, want, now) : { changed: false, reason: 'Access left unchanged' };
    const record = { refundId: refund.id, amount: want, status: refund.status === 'failed' ? 'failed' : refund.status === 'processed' ? 'processed' : 'pending', reason: reason.trim().slice(0, 500), by, at: now, requestId, entitlement };
    const refunded = refundedAmount(pay) + (counted(record) ? want : 0);
    await db.collection('payments').updateOne({ _id: paymentId }, {
      $push: { refunds: record },
      $set: { status: statusFor(pay, refunded), refundedAmount: refunded, refundLock: null, updatedAt: now },
    });
    const result = { ok: true, refund: { ...record, by: by ? String(by) : null }, paymentStatus: statusFor(pay, refunded), refundedAmount: refunded };
    await db.collection('refundRequests').updateOne({ _id: requestId }, { $set: { status: 'done', result } });
    return { status: 200, body: result, pay, record };
  } finally {
    await db.collection('payments').updateOne({ _id: paymentId, refundLock: now }, { $set: { refundLock: null } });
  }
}

/** Applies a refund's current state from Razorpay (webhook or reconcile). Adds refunds made in the dashboard too. */
export async function applyRefundStatus(db, entity, now = new Date()) {
  if (!entity?.id || !entity?.payment_id) return false;
  const pay = await db.collection('payments').findOne({ paymentId: entity.payment_id });
  if (!pay) return false;
  const status = entity.status === 'failed' ? 'failed' : entity.status === 'processed' ? 'processed' : 'pending';
  const refunds = [...(pay.refunds ?? [])];
  const i = refunds.findIndex((r) => r.refundId === entity.id);
  if (i >= 0) {
    if (refunds[i].status === status) return false;
    refunds[i] = { ...refunds[i], status, updatedAt: now };
  } else {
    refunds.push({ refundId: entity.id, amount: entity.amount, status, reason: 'Refunded outside Hirex (Razorpay dashboard)', by: null, at: entity.created_at ? new Date(entity.created_at * 1000) : now, external: true });
  }
  const refunded = refunds.filter(counted).reduce((s, r) => s + r.amount, 0);
  await db.collection('payments').updateOne({ _id: pay._id }, { $set: { refunds, refundedAmount: refunded, status: statusFor(pay, refunded), updatedAt: now } });
  return true;
}

export async function reconcileRefunds(db, pay) {
  if (!pay.paymentId) return 0;
  const list = await listRefunds(pay.paymentId);
  let changed = 0;
  for (const r of list?.items ?? []) if (await applyRefundStatus(db, r)) changed++;
  return changed;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (paise, currency = 'INR') => `${currency === 'INR' ? '₹' : `${currency} `}${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A self-contained, printable HTML receipt. */
export function receiptHtml(pay) {
  const no = receiptNumber(pay);
  const rows = [
    ['Receipt number', no], ['Date paid', pay.paidAt ? new Date(pay.paidAt).toUTCString() : ''], ['Billed to', [pay.name, pay.email].filter(Boolean).join(' · ')],
    ['Item', planName(pay.planId)], ['Amount', money(pay.amount, pay.currency)], ['Payment method', pay.method ?? ''],
    ['Razorpay payment', pay.paymentId ?? ''], ['Razorpay order', pay.orderId ?? ''],
  ];
  const refunds = (pay.refunds ?? []).map((r) => `<tr><td>${esc(new Date(r.at).toUTCString())}</td><td>${esc(money(r.amount, pay.currency))}</td><td>${esc(r.status)}</td><td>${esc(r.refundId)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hirex receipt ${esc(no)}</title>
<style>body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:640px;margin:40px auto;color:#111;padding:0 16px}h1{font-size:22px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left;font-size:14px}th{color:#555;font-weight:600}.muted{color:#666;font-size:12px}</style></head>
<body><h1>Payment receipt</h1><p class="muted">Hirex by AIZenera</p>
<table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
${refunds ? `<h2 style="font-size:16px;margin-top:24px">Refunds</h2><table><tr><th>Date</th><th>Amount</th><th>Status</th><th>Reference</th></tr>${refunds}</table>` : ''}
<p class="muted" style="margin-top:24px">Status: ${esc(pay.status)}. This receipt was generated from Hirex's payment record; the Razorpay reference above identifies the transaction.</p></body></html>`;
}
