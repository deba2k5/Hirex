// Receipts and refunds (#26), and product analytics (#29), through the real routes. Razorpay is the fake in
// support/harness.js. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
before(async () => {
  if (!dbTest.skip) api = await startApi({ env: { RAZORPAY_WEBHOOK_SECRET: 'hook-secret' } });
});
after(async () => api?.close());

const DAY = 86_400_000;
const daysLeft = (d) => Math.round((new Date(d) - Date.now()) / DAY);

async function paid(cand, extra = {}) {
  const _id = new ObjectId();
  const paymentId = `pay_${_id}`;
  const doc = { _id, userId: cand._id, email: cand.email, name: cand.displayName, planId: 'pro_month', amount: 19900, currency: 'INR', status: 'paid', orderId: `order_${_id}`, paymentId, method: 'upi', createdAt: new Date(), paidAt: new Date(), ...extra };
  await api.db.collection('payments').insertOne(doc);
  return doc;
}
const refund = (id, body) => api.call('POST', `/api/admin/billing/payments/${id}/refund`, { reason: 'Duplicate purchase', idempotencyKey: crypto.randomUUID(), ...body }, api.platformAdmin);

test('candidates see receipts and payment states; receipts are theirs only and need a confirmed payment', dbTest, async () => {
  const cand = await api.candidate();
  const other = await api.candidate();
  const p = await paid(cand);
  await api.db.collection('payments').insertMany([
    { userId: cand._id, planId: 'pro_year', amount: 99900, currency: 'INR', status: 'created', orderId: `o_${new ObjectId()}`, createdAt: new Date() },
    { userId: cand._id, planId: 'pro_year', amount: 99900, currency: 'INR', status: 'created', orderId: `o_${new ObjectId()}`, lastError: 'Card declined', createdAt: new Date() },
  ]);
  const me = (await api.call('GET', '/api/billing/me', undefined, cand)).body.payments;
  assert.deepEqual(me.map((x) => x.displayStatus).sort(), ['failed', 'paid', 'pending']);
  const row = me.find((x) => x.id === String(p._id));
  assert.match(row.receiptNo, /^HX-\d{6}-[0-9A-F]{8}$/);
  assert.equal(row.paymentId, p.paymentId);

  const receipt = await api.call('GET', `/api/billing/receipts/${p._id}`, undefined, cand);
  assert.equal(receipt.status, 200);
  assert.match(receipt.headers.get('content-disposition'), /hirex-receipt-HX-/);
  assert.match(receipt.body, new RegExp(row.receiptNo));
  assert.match(receipt.body, /₹199\.00/);
  assert.equal((await api.call('GET', `/api/billing/receipts/${p._id}`, undefined, other)).status, 404);
  const pending = me.find((x) => x.displayStatus === 'pending');
  assert.equal((await api.call('GET', `/api/billing/receipts/${pending.id}`, undefined, cand)).status, 409);
  // the receipt number is derived, so asking twice (or a repeated callback) never mints another
  assert.equal((await api.call('GET', '/api/billing/me', undefined, cand)).body.payments.find((x) => x.id === String(p._id)).receiptNo, row.receiptNo);
});

test('a refund is checked with Razorpay, recorded once per request, audited, and keeps the history', dbTest, async () => {
  const cand = await api.candidate({ proUntil: new Date(Date.now() + 30 * DAY) });
  const p = await paid(cand);
  assert.equal((await api.call('POST', `/api/admin/billing/payments/${p._id}/refund`, { reason: 'x'.repeat(10), idempotencyKey: crypto.randomUUID() }, await api.recruiter(await api.org()))).status, 403, 'platform admin only');
  assert.equal((await refund(p._id, { amount: 50 })).status, 400, 'below ₹1');
  assert.equal((await refund(p._id, { amount: 30000 })).status, 400, 'more than was paid');
  assert.equal((await refund(p._id, { reason: 'no' })).status, 400);

  const key = crypto.randomUUID();
  const [a, b] = await Promise.all([refund(p._id, { amount: 9900, idempotencyKey: key }), refund(p._id, { amount: 9900, idempotencyKey: key })]);
  assert.ok([a.status, b.status].includes(200));
  assert.ok([a, b].every((r) => r.status === 200 || r.body.error === 'refund_in_progress'));
  const again = await refund(p._id, { amount: 9900, idempotencyKey: key });
  assert.equal(again.body.repeated, true, 'the same request is answered from the first result');
  assert.equal(api.razorpay.refunds.filter((r) => r.payment_id === p.paymentId).length, 1, 'Razorpay was asked once');

  let row = await api.db.collection('payments').findOne({ _id: p._id });
  assert.equal(row.status, 'partially_refunded');
  assert.equal(row.refundedAmount, 9900);
  assert.equal(row.amount, 19900, 'the original payment record is kept');
  assert.equal(daysLeft((await api.db.collection('users').findOne({ _id: cand._id })).proUntil), 30, 'access is unchanged unless asked');

  // the rest, revoking the Pro time it paid for
  const rest = await refund(p._id, { revokeAccess: true });
  assert.equal(rest.status, 200);
  assert.equal(rest.body.paymentStatus, 'refunded');
  assert.equal(rest.body.refund.entitlement.changed, true);
  assert.equal(daysLeft((await api.db.collection('users').findOne({ _id: cand._id })).proUntil), 15);
  assert.equal((await refund(p._id, {})).status, 409, 'nothing left to refund');

  const trail = (await api.call('GET', '/api/admin/audit?action=payment.refund', undefined, api.platformAdmin)).body.events;
  assert.equal(trail.filter((e) => e.target.id === String(p._id)).length, 2);
  const me = (await api.call('GET', '/api/billing/me', undefined, cand)).body.payments.find((x) => x.id === String(p._id));
  assert.equal(me.displayStatus, 'refunded');
  assert.equal(me.refunds.length, 2);
  assert.match((await api.call('GET', `/api/billing/receipts/${p._id}`, undefined, cand)).body, /Refunds/);
});

test('refund states reconcile from Razorpay webhooks, including failures and dashboard refunds', dbTest, async () => {
  const cand = await api.candidate();
  const p = await paid(cand);
  const r = await refund(p._id, { amount: 19900 });
  const refundId = r.body.refund.refundId;
  const hook = (event, entity) => {
    const body = JSON.stringify({ event, payload: { refund: { entity } } });
    return fetch(`${api.base}/api/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': crypto.createHmac('sha256', 'hook-secret').update(body).digest('hex') }, body });
  };
  assert.equal((await hook('refund.failed', { id: refundId, payment_id: p.paymentId, amount: 19900, status: 'failed' })).status, 200);
  let row = await api.db.collection('payments').findOne({ _id: p._id });
  assert.equal(row.status, 'paid', 'a failed refund gives the money back to the payment');
  assert.equal(row.refundedAmount, 0);
  await hook('refund.processed', { id: 'rfnd_dashboard', payment_id: p.paymentId, amount: 5000, status: 'processed', created_at: Math.floor(Date.now() / 1000) });
  row = await api.db.collection('payments').findOne({ _id: p._id });
  assert.equal(row.status, 'partially_refunded');
  assert.ok(row.refunds.some((x) => x.refundId === 'rfnd_dashboard' && x.external));
});

test('analytics record the activation funnel without personal data, mark test traffic, and can be turned off', dbTest, async () => {
  const { track, analyticsSummary } = await import('../lib/analytics.js');
  const org = await api.org({ name: 'Pilot College' });
  const testOrg = await api.org({ name: 'QA org', test: true });
  const rec = await api.recruiter(org);
  const cand = await api.candidate();

  await api.call('POST', '/api/org/join', { code: org.joinCode }, cand);
  await api.call('GET', '/api/admin/overview', undefined, rec);
  await api.call('GET', '/api/admin/overview', undefined, rec); // the same day counts once
  await track(api.db, 'exam.scheduled', { orgId: org._id, userId: rec._id, props: { examType: 'general', title: 'should be dropped' } });
  await track(api.db, 'exam.completed', { orgId: org._id, userId: cand._id, props: { status: 'submitted' }, dedupe: 's1' });
  await track(api.db, 'exam.completed', { orgId: org._id, userId: cand._id, props: { status: 'submitted' }, dedupe: 's1' });
  await track(api.db, 'exam.scheduled', { orgId: testOrg._id });
  await new Promise((r) => setTimeout(r, 200));

  const events = await api.db.collection('analyticsEvents').find({ orgId: org._id }).toArray();
  assert.deepEqual(events.map((e) => e.name).sort(), ['candidate.joined_org', 'exam.completed', 'exam.scheduled', 'recruiter.active']);
  const text = JSON.stringify(events);
  assert.doesNotMatch(text, new RegExp(`${cand.email}|${rec.email}|${cand._id}|${rec._id}|should be dropped`), 'no emails, ids or free text');
  assert.deepEqual(events.find((e) => e.name === 'exam.scheduled').props, { examType: 'general' });

  const summary = (await api.call('GET', '/api/admin/analytics', undefined, api.platformAdmin)).body;
  const pilot = summary.organizations.find((o) => o.orgId === String(org._id));
  assert.equal(pilot.candidatesJoined, 1);
  assert.equal(pilot.examsScheduled, 1);
  assert.equal(pilot.attemptsCompleted, 1);
  assert.equal(pilot.activeRecruiters, 1);
  assert.equal(pilot.recruiterActiveDays, 1);
  assert.ok(!summary.organizations.some((o) => o.orgId === String(testOrg._id)), 'test traffic is left out by default');
  const withTest = await analyticsSummary(api.db, { include: ['real', 'test'] });
  assert.ok(withTest.organizations.some((o) => o.orgId === String(testOrg._id)));
  assert.equal((await api.call('GET', '/api/admin/analytics', undefined, rec)).status, 403, 'platform admin only');

  // an institution opts out: its events are deleted and no new ones are kept
  assert.equal((await api.call('PUT', '/api/analytics/opt-out', { optOut: true }, rec)).body.optOut, true);
  assert.equal(await api.db.collection('analyticsEvents').countDocuments({ orgId: org._id }), 0);
  assert.equal(await track(api.db, 'exam.scheduled', { orgId: org._id }), false);

  // switched off everywhere, core flows still work
  process.env.ANALYTICS = 'off';
  try {
    const before = await api.db.collection('analyticsEvents').countDocuments({});
    const joiner = await api.candidate();
    assert.equal((await api.call('POST', '/api/org/join', { code: testOrg.joinCode }, joiner)).status, 200);
    assert.equal(await api.db.collection('analyticsEvents').countDocuments({}), before);
  } finally {
    delete process.env.ANALYTICS;
  }
});
