// Payments and face enrollment through the real routes. Razorpay is the fake in support/harness.js. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { dbTest, startApi } from './support/harness.js';

let api;
before(async () => {
  if (!dbTest.skip) api = await startApi({ env: { RAZORPAY_WEBHOOK_SECRET: 'hook-secret' } });
});
after(async () => api?.close());

const DAY = 86_400_000;
/** Consent to every notice, as the candidate app asks before recording (needed once #46's consent checks are in). */
const consentAll = (user) => api.db.collection('consentRecords').insertMany(['camera', 'microphone', 'recording', 'face_enrollment']
  .map((notice) => ({ userId: user._id, notice, version: '2026-12-28', choice: 'accepted', at: new Date() })));
const sign = (orderId, paymentId) => crypto.createHmac('sha256', 'fake-secret').update(`${orderId}|${paymentId}`).digest('hex');
const daysLeft = (d) => Math.round((new Date(d) - Date.now()) / DAY);

async function paidOrder(cand, planId = 'pro_month', payment = {}) {
  const order = await api.call('POST', '/api/billing/orders', { planId }, cand);
  assert.equal(order.status, 200);
  const paymentId = `pay_${order.body.orderId}`;
  api.razorpay.payments.set(paymentId, { id: paymentId, order_id: order.body.orderId, amount: order.body.amount, currency: 'INR', status: 'captured', method: 'upi', ...payment });
  return { orderId: order.body.orderId, paymentId };
}

test('checkout, a retry and the webhook together grant Pro once', dbTest, async () => {
  const cand = await api.candidate();
  const { orderId, paymentId } = await paidOrder(cand);
  const verify = () => api.call('POST', '/api/billing/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(orderId, paymentId) }, cand);
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
  const webhook = () => fetch(`${api.base}/api/billing/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': crypto.createHmac('sha256', 'hook-secret').update(body).digest('hex') },
    body,
  });
  const results = await Promise.all([verify(), verify(), webhook(), webhook()]);
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
  const user = await api.db.collection('users').findOne({ _id: cand._id });
  assert.equal(daysLeft(user.proUntil), 30);
  assert.equal((await api.db.collection('payments').findOne({ orderId })).status, 'paid');
  assert.equal((await verify()).status, 200, 'a later retry is harmless');
  assert.equal(daysLeft((await api.db.collection('users').findOne({ _id: cand._id })).proUntil), 30);
});

test('a bad signature, someone else\'s order or a wrong amount grants nothing', dbTest, async () => {
  const cand = await api.candidate();
  const { orderId, paymentId } = await paidOrder(cand);
  assert.equal((await api.call('POST', '/api/billing/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: 'f'.repeat(64) }, cand)).status, 400);
  const other = await api.candidate();
  assert.equal((await api.call('POST', '/api/billing/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(orderId, paymentId) }, other)).status, 404);

  const cheap = await paidOrder(cand, 'pro_year', { amount: 100 });
  const r = await api.call('POST', '/api/billing/verify', { razorpay_order_id: cheap.orderId, razorpay_payment_id: cheap.paymentId, razorpay_signature: sign(cheap.orderId, cheap.paymentId) }, cand);
  assert.equal(r.status, 409);
  assert.equal((await api.db.collection('users').findOne({ _id: cand._id })).proUntil, undefined);

  const forged = await fetch(`${api.base}/api/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'nope' }, body: '{}' });
  assert.equal(forged.status, 400);
});

test('two plans paid at once both add their time', dbTest, async () => {
  const cand = await api.candidate({ proUntil: new Date(Date.now() + 10 * DAY) });
  const orders = [await paidOrder(cand, 'pro_month'), await paidOrder(cand, 'pro_year')];
  await Promise.all(orders.map(({ orderId, paymentId }) => api.call('POST', '/api/billing/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(orderId, paymentId) }, cand)));
  assert.equal(daysLeft((await api.db.collection('users').findOne({ _id: cand._id })).proUntil), 10 + 30 + 365);
});

test('face enrollment checks the embedding and happens once until a recruiter clears it', dbTest, async () => {
  const cand = await api.candidate();
  await consentAll(cand);
  const face = Array.from({ length: 128 }, (_, i) => i / 1000);
  assert.equal((await api.call('POST', '/api/face/enroll', { embedding: [1, 2, 3] }, cand)).status, 400);
  assert.equal((await api.call('POST', '/api/face/enroll', { embedding: face.map(() => Number.NaN) }, cand)).status, 400);
  const results = await Promise.all([1, 2, 3].map(() => api.call('POST', '/api/face/enroll', { embedding: face }, cand)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 2);

  assert.equal((await api.call('POST', '/api/face/match', { embedding: face }, cand)).body.match, true);
  assert.equal((await api.call('POST', '/api/face/match', { embedding: face.map((v) => v + 1) }, cand)).body.match, false);

  const org = await api.org();
  const otherRec = await api.recruiter(org);
  assert.equal((await api.call('DELETE', `/api/admin/candidates/${cand._id}/face`, undefined, otherRec)).status, 404, 'another institution cannot reset it');
  assert.equal((await api.call('DELETE', `/api/admin/candidates/${cand._id}/face`, undefined, api.platformAdmin)).status, 200);
  assert.equal((await api.call('POST', '/api/face/enroll', { embedding: face }, cand)).status, 200);
});
