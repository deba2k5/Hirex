// Payments with Razorpay: students buy Hirex Pro passes; the recruiter console sees every payment.
import express from 'express';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { hashPassword } from '../lib/passwords.js';
import { ENTERPRISE_PLANS, ENTERPRISE_PERKS, getOrg, orgDto, orgUsage, platformOnly } from '../lib/orgs.js';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { log } from '../lib/logger.js';
import { recordAudit } from '../lib/audit.js';
import { applyRefundStatus, receiptAvailable, receiptHtml, receiptNumber, reconcileRefunds, refundPayment, refundedAmount } from '../lib/refunds.js';
import {
  PLANS, PRO_PERKS, razorpayConfig, createOrder, checkoutSignatureOk, webhookSignatureOk, settleOrder, proStatus, ensureBillingIndexes, planName,
} from '../lib/razorpay.js';

let indexed = false;
async function db() {
  const d = await getDb();
  if (!indexed) { indexed = true; void ensureBillingIndexes(d); }
  return d;
}
const planList = () => Object.values(PLANS).map(({ id, name, amount, days, blurb, best }) => ({ id, name, amount, days, blurb, best: Boolean(best) }));
const paymentDto = (p) => ({
  id: String(p._id), planId: p.planId, planName: planName(p.planId), kind: p.kind ?? 'pro', amount: p.amount, currency: p.currency,
  status: p.status, orderId: p.orderId, paymentId: p.paymentId ?? null, method: p.method ?? null, createdAt: p.createdAt, paidAt: p.paidAt ?? null,
  // a checkout that reported an error and was never paid reads as failed; a fresh one as pending
  displayStatus: p.status === 'created' ? (p.lastError ? 'failed' : 'pending') : p.status,
  refundedAmount: refundedAmount(p),
  refunds: (p.refunds ?? []).map((r) => ({ refundId: r.refundId, amount: r.amount, status: r.status, at: r.at })),
  receiptNo: receiptAvailable(p) ? receiptNumber(p) : null,
});

export const billing = express.Router();

billing.get('/plans', (_req, res) => {
  const c = razorpayConfig();
  const enterprise = Object.values(ENTERPRISE_PLANS).map(({ id, name, amount, days, recruiters, students, best }) => ({ id, name, amount, days, recruiters, students, best: Boolean(best) }));
  res.json({ enabled: c.enabled, live: c.live, enforce: c.enforce, currency: 'INR', plans: planList(), perks: PRO_PERKS, enterprise, enterprisePerks: ENTERPRISE_PERKS });
});

billing.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const d = await db();
  const uid = new ObjectId(req.userId);
  const user = await d.collection('users').findOne({ _id: uid }, { projection: { proUntil: 1, proPlan: 1, freeTrial: 1 } });
  const [payments, used] = await Promise.all([
    d.collection('payments').find({ userId: uid }).sort({ createdAt: -1 }).limit(20).toArray(),
    user?.freeTrial ? d.collection('examSessions').distinct('section', { userId: uid, scheduledExamId: null }) : [],
  ]);
  res.json({
    pro: { ...proStatus(user), plan: user?.proPlan ?? null },
    // the free trial: which practice sections have used their one attempt
    trial: user?.freeTrial ? { attemptsPerSection: 1, usedSections: used.filter(Boolean) } : null,
    payments: payments.map(paymentDto),
  });
}));

billing.post('/orders', requireAuth, requireRole('candidate'), asyncHandler(async (req, res) => {
  const c = razorpayConfig();
  if (!c.enabled) return res.status(503).json({ error: 'payments_not_configured', detail: 'Payments are not set up yet.' });
  const plan = PLANS[String(req.body?.planId ?? '')];
  if (!plan) return res.status(400).json({ error: 'invalid_plan' });
  const d = await db();
  const userId = new ObjectId(req.userId);
  const user = await d.collection('users').findOne({ _id: userId }, { projection: { email: 1, displayName: 1 } });
  if (!user) return res.status(404).json({ error: 'not_found' });

  // reuse an unpaid order for the same plan from the last 20 minutes (double clicks, reopened checkout)
  const recent = await d.collection('payments').findOne({ userId, planId: plan.id, status: 'created', createdAt: { $gt: new Date(Date.now() - 20 * 60_000) } });
  let orderId = recent?.orderId;
  if (!orderId) {
    const _id = new ObjectId();
    let order;
    try {
      order = await createOrder(plan.amount, `hx_${_id}`, { userId: String(userId), planId: plan.id });
    } catch (err) {
      log.error('razorpay order failed', { err: err.message, code: err.code, status: err.status });
      return res.status(502).json({ error: 'payment_provider_error', detail: 'Could not start the payment. Please try again.' });
    }
    orderId = order.id;
    await d.collection('payments').insertOne({
      _id, userId, email: user.email ?? null, name: user.displayName ?? null, planId: plan.id, amount: plan.amount, currency: 'INR',
      status: 'created', orderId, createdAt: new Date(),
    });
  }
  res.json({
    keyId: c.keyId, orderId, amount: plan.amount, currency: 'INR', planName: plan.name,
    prefill: { name: user.displayName ?? '', email: user.email ?? '' },
  });
}));

billing.post('/verify', requireAuth, asyncHandler(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
  if (![orderId, paymentId, signature].every((v) => typeof v === 'string' && v.length < 200)) return res.status(400).json({ error: 'invalid_input' });
  if (!checkoutSignatureOk(orderId, paymentId, signature)) return res.status(400).json({ error: 'bad_signature', detail: 'The payment could not be verified.' });
  const d = await db();
  const pay = await d.collection('payments').findOne({ orderId });
  if (!pay || pay.kind === 'enterprise' || String(pay.userId) !== req.userId) return res.status(404).json({ error: 'unknown_order' });
  try {
    const r = await settleOrder(d, orderId, paymentId, 'checkout');
    if (!r.ok) return res.status(409).json({ error: r.error, detail: 'The payment was not completed.' });
    const user = await d.collection('users').findOne({ _id: pay.userId }, { projection: { proUntil: 1, proPlan: 1 } });
    res.json({ ok: true, pro: { ...proStatus(user), plan: user?.proPlan ?? null } });
  } catch (err) {
    log.error('razorpay verify failed', { err: err.message, orderId });
    res.status(502).json({ error: 'payment_provider_error', detail: 'Payment received; confirmation is delayed. It will appear shortly.' });
  }
}));

billing.post('/failed', requireAuth, asyncHandler(async (req, res) => {
  const orderId = String(req.body?.orderId ?? '').slice(0, 100);
  const reason = String(req.body?.reason ?? '').slice(0, 200);
  const d = await db();
  await d.collection('payments').updateOne({ orderId, userId: new ObjectId(req.userId), status: 'created' }, { $set: { lastError: reason, lastErrorAt: new Date() } });
  res.json({ ok: true });
}));


// A printable receipt, for the payer (or, for an institution's licence, its recruiters) once the payment is confirmed.
billing.get('/receipts/:id', requireAuth, asyncHandler(async (req, res) => {
  const id = ObjectId.isValid(String(req.params.id)) ? new ObjectId(String(req.params.id)) : null;
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const d = await db();
  const pay = await d.collection('payments').findOne({ _id: id });
  const platformAdmin = req.role === 'recruiter' && !req.orgId;
  const allowed = pay && (String(pay.userId ?? '') === req.userId || platformAdmin || (pay.orgId && req.orgId && String(pay.orgId) === String(req.orgId)));
  if (!allowed) return res.status(404).json({ error: 'not_found' });
  if (!receiptAvailable(pay)) return res.status(409).json({ error: 'not_paid', detail: 'A receipt is available once the payment is confirmed.' });
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="hirex-receipt-${receiptNumber(pay)}.html"`, 'Cache-Control': 'no-store' });
  res.send(receiptHtml(pay));
}));

// ---------------------------------------------------------------- Enterprise licences (institutions)
// New institution: no login needed; the purchaser's details become the first recruiter login once Razorpay confirms.
// Renewal: an institution's recruiter, signed in.
function optionalAuth(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  try { return jwt.verify(h.slice(7), process.env.JWT_SECRET); } catch { return null; }
}
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

billing.post('/enterprise/orders', asyncHandler(async (req, res) => {
  const c = razorpayConfig();
  if (!c.enabled) return res.status(503).json({ error: 'payments_not_configured', detail: 'Payments are not set up yet.' });
  const plan = ENTERPRISE_PLANS[String(req.body?.planId ?? '')];
  if (!plan) return res.status(400).json({ error: 'invalid_plan' });
  const d = await db();
  const auth = optionalAuth(req);
  const doc = { _id: new ObjectId(), kind: 'enterprise', planId: plan.id, amount: plan.amount, currency: 'INR', status: 'created', createdAt: new Date() };
  let prefill;
  if (auth?.role === 'recruiter' && auth.org) {
    const org = await getOrg(d, auth.org);
    if (!org) return res.status(404).json({ error: 'not_found' });
    Object.assign(doc, { orgId: org._id, userId: new ObjectId(auth.sub), name: org.name, email: org.contact?.email ?? null });
    prefill = { name: org.contact?.name ?? '', email: org.contact?.email ?? '', contact: org.contact?.phone ?? '' };
  } else if (auth?.role === 'recruiter') {
    return res.status(400).json({ error: 'invalid_input', detail: 'The platform admin account cannot buy a licence.' });
  } else {
    const institution = clip(req.body?.institution, 120);
    const name = clip(req.body?.name, 80);
    const email = clip(req.body?.email, 160).toLowerCase();
    const phone = clip(req.body?.phone, 20);
    const password = req.body?.password;
    if (institution.length < 3) return res.status(400).json({ error: 'invalid_input', detail: 'Enter the institution name.' });
    if (name.length < 2) return res.status(400).json({ error: 'invalid_input', detail: 'Enter your name.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'invalid_input', detail: 'Enter a valid email address.' });
    if (!/^\+?[0-9 ]{10,15}$/.test(phone)) return res.status(400).json({ error: 'invalid_input', detail: 'Enter a valid phone number.' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) return res.status(400).json({ error: 'invalid_input', detail: 'Choose a password of at least 8 characters.' });
    if (await d.collection('users').findOne({ email })) return res.status(409).json({ error: 'email_taken', detail: 'An account with this email already exists. Use another email for the recruiter login.' });
    Object.assign(doc, { name: institution, email, pendingOrg: { institution, name, email, phone, passwordHash: await hashPassword(password) } });
    prefill = { name, email, contact: phone };
  }
  let order;
  try {
    order = await createOrder(plan.amount, `hx_${doc._id}`, { kind: 'enterprise', planId: plan.id, institution: doc.name.slice(0, 200) });
  } catch (err) {
    log.error('razorpay enterprise order failed', { err: err.message, code: err.code, status: err.status });
    return res.status(502).json({ error: 'payment_provider_error', detail: 'Could not start the payment. Please try again.' });
  }
  doc.orderId = order.id;
  await d.collection('payments').insertOne(doc);
  res.json({ keyId: c.keyId, orderId: order.id, amount: plan.amount, currency: 'INR', planName: plan.name, prefill });
}));

billing.post('/enterprise/verify', asyncHandler(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
  if (![orderId, paymentId, signature].every((v) => typeof v === 'string' && v.length < 200)) return res.status(400).json({ error: 'invalid_input' });
  if (!checkoutSignatureOk(orderId, paymentId, signature)) return res.status(400).json({ error: 'bad_signature', detail: 'The payment could not be verified.' });
  const d = await db();
  const pay = await d.collection('payments').findOne({ orderId, kind: 'enterprise' });
  if (!pay) return res.status(404).json({ error: 'unknown_order' });
  try {
    const r = await settleOrder(d, orderId, paymentId, 'checkout');
    if (!r.ok) return res.status(409).json({ error: r.error, detail: 'The payment was not completed.' });
    const fresh = await d.collection('payments').findOne({ _id: pay._id });
    const org = await d.collection('organizations').findOne({ _id: fresh.orgId });
    // a new institution's purchaser is signed straight in (only shortly after paying)
    let token = null;
    if (!pay.userId && fresh.paidAt && Date.now() - new Date(fresh.paidAt).getTime() < 30 * 60_000) {
      const rec = await d.collection('users').findOne({ email: pay.pendingOrg?.email, role: 'recruiter', orgId: org._id });
      if (rec) token = jwt.sign({ sub: String(rec._id), role: 'recruiter', org: String(org._id) }, process.env.JWT_SECRET, { expiresIn: '7d' });
    }
    res.json({ ok: true, token, org: orgDto(org, await orgUsage(d, org._id)) });
  } catch (err) {
    log.error('razorpay enterprise verify failed', { err: err.message, orderId });
    res.status(502).json({ error: 'payment_provider_error', detail: 'Payment received; confirmation is delayed. Sign in with your email in a few minutes.' });
  }
}));

// Razorpay → us. Configure in Dashboard → Webhooks: URL /api/billing/webhook, events payment.captured, order.paid, payment.failed.
billing.post('/webhook', asyncHandler(async (req, res) => {
  if (!razorpayConfig().webhook) return res.status(503).json({ error: 'webhook_not_configured' });
  if (!webhookSignatureOk(req.rawBody, req.headers['x-razorpay-signature'])) return res.status(400).json({ error: 'bad_signature' });
  const event = req.body?.event;
  const entity = req.body?.payload?.payment?.entity;
  const d = await db();
  try {
    if ((event === 'payment.captured' || event === 'order.paid') && entity?.order_id) {
      const r = await settleOrder(d, entity.order_id, entity.id, 'webhook');
      if (!r.ok && r.error !== 'unknown_order') log.warn('webhook settle', { event, error: r.error, orderId: entity.order_id });
    } else if (event?.startsWith('refund.') && req.body?.payload?.refund?.entity) {
      await applyRefundStatus(d, req.body.payload.refund.entity);
    } else if (event === 'payment.failed' && entity?.order_id) {
      await d.collection('payments').updateOne({ orderId: entity.order_id, status: 'created' },
        { $set: { lastError: entity.error_description ?? 'failed', lastErrorAt: new Date() } });
    }
  } catch (err) {
    log.error('webhook failed', { err: err.message, event });
    return res.status(500).json({ error: 'retry' }); // Razorpay retries non-2xx deliveries
  }
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- recruiter console
export const adminBilling = express.Router();
adminBilling.use(requireAuth, requireRole('recruiter'), platformOnly);
adminBilling.get('/', asyncHandler(async (_req, res) => {
  const d = await db();
  const c = razorpayConfig();
  const [recent, totals, pro, orgs] = await Promise.all([
    d.collection('payments').find({}).sort({ createdAt: -1 }).limit(100).toArray(),
    d.collection('payments').aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' }, refunded: { $sum: { $ifNull: ['$refundedAmount', 0] } } } }]).toArray(),
    d.collection('users').countDocuments({ proUntil: { $gt: new Date() } }),
    d.collection('organizations').countDocuments({ validUntil: { $gt: new Date() } }),
  ]);
  const by = Object.fromEntries(totals.map((t) => [t._id, t]));
  res.json({
    config: { enabled: c.enabled, live: c.live, webhook: c.webhook, enforce: c.enforce, keyId: c.keyId ? `${c.keyId.slice(0, 13)}…` : null },
    summary: {
      // collected minus refunds, across fully, partly and not refunded payments
      revenue: ['paid', 'partially_refunded', 'refunded'].reduce((n, k) => n + (by[k]?.amount ?? 0) - (by[k]?.refunded ?? 0), 0),
      refunded: ['partially_refunded', 'refunded'].reduce((n, k) => n + (by[k]?.refunded ?? 0), 0),
      paid: (by.paid?.count ?? 0) + (by.partially_refunded?.count ?? 0) + (by.refunded?.count ?? 0),
      pending: by.created?.count ?? 0, activePro: pro, activeOrgs: orgs,
    },
    payments: recent.map((p) => ({ ...paymentDto(p), name: p.name ?? null, email: p.email ?? null, lastError: p.lastError ?? null })),
  });
}));

// Refund a paid payment (all or part). Checked against Razorpay's answer, audited, and the history is kept.
adminBilling.post('/payments/:id/refund', asyncHandler(async (req, res) => {
  const id = ObjectId.isValid(String(req.params.id)) ? new ObjectId(String(req.params.id)) : null;
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  if (!razorpayConfig().enabled) return res.status(503).json({ error: 'payments_not_configured' });
  const d = await db();
  const by = ObjectId.isValid(String(req.userId)) ? new ObjectId(String(req.userId)) : null;
  const r = await refundPayment(d, id, { amount: req.body?.amount, reason: req.body?.reason, revokeAccess: req.body?.revokeAccess === true, idempotencyKey: req.body?.idempotencyKey, by });
  if (r.record && !r.body.repeated) {
    await recordAudit(d, req, {
      action: 'payment.refund',
      orgId: r.pay.orgId ?? null,
      target: { type: 'payment', id, label: `${planName(r.pay.planId)} · ${r.pay.email ?? ''}` },
      before: { status: r.pay.status },
      after: { status: r.body.paymentStatus, refundAmount: r.record.amount, refundStatus: r.record.status, accessChanged: Boolean(r.record.entitlement?.changed) },
      note: r.record.reason,
    });
  }
  res.status(r.status).json(r.body);
}));

// Pull the current refund states from Razorpay (also picks up refunds made in its dashboard).
adminBilling.post('/payments/:id/reconcile', asyncHandler(async (req, res) => {
  const id = ObjectId.isValid(String(req.params.id)) ? new ObjectId(String(req.params.id)) : null;
  if (!id) return res.status(400).json({ error: 'invalid_id' });
  const d = await db();
  const pay = await d.collection('payments').findOne({ _id: id });
  if (!pay) return res.status(404).json({ error: 'not_found' });
  try {
    const changed = await reconcileRefunds(d, pay);
    res.json({ changed, payment: paymentDto(await d.collection('payments').findOne({ _id: id })) });
  } catch (err) {
    res.status(502).json({ error: 'payment_provider_error', detail: err.message });
  }
}));
