// Settlement and seat limits depend on MongoDB's own atomic updates, so these tests need a real server:
//   TEST_MONGODB_URI=mongodb://localhost:27017 npm test
// They use a throwaway database and never contact Razorpay. Without the variable they are skipped.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { ensureBillingIndexes, settleOrder } from '../lib/razorpay.js';
import { createRecruiter, joinOrg } from '../lib/orgs.js';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'TEST_MONGODB_URI is not set' };
const DAY = 86_400_000;
let client;
let db;
const realFetch = globalThis.fetch;
const col = (name) => db.collection(name);
const daysLeft = (date) => Math.round((new Date(date) - Date.now()) / DAY);

before(async () => {
  if (!uri) return;
  client = await new MongoClient(uri).connect();
  db = client.db(`hirex_test_${new ObjectId()}`);
  await ensureBillingIndexes(db);
  await col('users').createIndex({ email: 1 }, { unique: true, sparse: true });
  // Razorpay stand-in: payment "pay_<order>" is captured for that order's exact amount
  globalThis.fetch = async (url) => {
    const orderId = decodeURIComponent(String(url).split('/payments/')[1]).slice(4);
    const pay = await col('payments').findOne({ orderId });
    return new Response(JSON.stringify({ order_id: orderId, amount: pay.amount, currency: 'INR', status: 'captured', method: 'upi' }));
  };
});
after(async () => {
  globalThis.fetch = realFetch;
  if (db) await db.dropDatabase();
  await client?.close();
});

const settle = (orderId, on = db) => settleOrder(on, orderId, `pay_${orderId}`, 'test');
const order = async (fields) => {
  const _id = new ObjectId();
  const orderId = `order_${_id}`;
  await col('payments').insertOne({ _id, orderId, amount: 100, currency: 'INR', status: 'created', createdAt: new Date(), ...fields });
  return orderId;
};
const user = async (fields = {}) => {
  const _id = new ObjectId();
  await col('users').insertOne({ _id, email: `${_id}@example.test`, role: 'candidate', ...fields });
  return _id;
};
const newOrg = async (seats) => {
  const org = { _id: new ObjectId(), name: 'Test', joinCode: String(new ObjectId()).slice(-10).toUpperCase(), seats, validUntil: new Date(Date.now() + 10 * DAY) };
  await col('organizations').insertOne(org);
  return org;
};
/** The same database, but marking a payment paid fails: the server "stops" right after the grant. */
const stopsBeforePaid = () => ({
  collection: (name) => {
    const c = col(name);
    return name !== 'payments' ? c : { findOne: c.findOne.bind(c), updateOne: async () => { throw new Error('stopped'); } };
  },
});

test('two orders settled together both add their time, each once', opts, async () => {
  const userId = await user({ proUntil: new Date(Date.now() + 10 * DAY) });
  const orders = await Promise.all(['pro_month', 'pro_month', 'pro_year'].map((planId) => order({ userId, planId })));
  const results = await Promise.all([...orders, ...orders].map((id) => settle(id))); // checkout and webhook at once
  assert.ok(results.every((r) => r.ok));
  assert.equal(daysLeft((await col('users').findOne({ _id: userId })).proUntil), 10 + 30 + 30 + 365);
});

test('an expired pass starts again from today', opts, async () => {
  const userId = await user({ proUntil: new Date(Date.now() - 50 * DAY) });
  await settle(await order({ userId, planId: 'pro_month' }));
  assert.equal(daysLeft((await col('users').findOne({ _id: userId })).proUntil), 30);
});

test('a settlement that stops half-way is finished by a retry without granting twice', opts, async () => {
  const userId = await user();
  const id = await order({ userId, planId: 'pro_month' });
  await assert.rejects(settle(id, stopsBeforePaid()), /stopped/);
  assert.equal((await col('payments').findOne({ orderId: id })).status, 'created');
  assert.equal((await settle(id)).ok, true);
  assert.equal((await settle(id)).already, true);
  assert.equal((await col('payments').findOne({ orderId: id })).status, 'paid');
  assert.equal(daysLeft((await col('users').findOne({ _id: userId })).proUntil), 30);
});

test('a new institution is created once, even after a stop and parallel retries', opts, async () => {
  const email = `buyer.${new ObjectId()}@example.test`;
  const id = await order({ kind: 'enterprise', planId: 'ent_quarter', pendingOrg: { institution: 'College', name: 'Buyer', email, phone: '1', passwordHash: 'hash' } });
  await assert.rejects(settle(id, stopsBeforePaid()), /stopped/);
  await Promise.all([settle(id), settle(id), settle(id)]);
  const pay = await col('payments').findOne({ orderId: id });
  assert.equal(await col('organizations').countDocuments({ 'contact.email': email }), 1);
  assert.equal(await col('users').countDocuments({ email, role: 'recruiter', orgId: pay.orgId }), 1);
  assert.equal(pay.pendingOrg.passwordHash, undefined);
});

test('two renewals settled together both extend the licence and its students', opts, async () => {
  const org = await newOrg({ recruiters: 2, students: 5 });
  const student = await user({ orgId: org._id });
  const ids = await Promise.all(['ent_quarter', 'ent_year'].map((planId) => order({ kind: 'enterprise', orgId: org._id, planId })));
  await Promise.all([...ids, ...ids].map((id) => settle(id)));
  const fresh = await col('organizations').findOne({ _id: org._id });
  assert.equal(daysLeft(fresh.validUntil), 10 + 91 + 365);
  assert.deepEqual(fresh.seats, { recruiters: 2, students: 500 });
  assert.equal(daysLeft((await col('users').findOne({ _id: student })).proUntil), 10 + 91 + 365);
});

test('students racing for the last seats never exceed the licence', opts, async () => {
  const org = await newOrg({ recruiters: 2, students: 5 });
  const ids = await Promise.all(Array.from({ length: 25 }, () => user()));
  const results = await Promise.all(ids.map((id) => joinOrg(db, id, org.joinCode)));
  const joined = results.filter((r) => r.ok).length;
  assert.ok(joined >= 1 && joined <= 5, `${joined} joined`);
  assert.equal(await col('users').countDocuments({ orgId: org._id }), joined);
  // everyone turned away is untouched: no membership and no Pro
  assert.equal(await col('users').countDocuments({ _id: { $in: ids }, orgId: { $exists: false }, proUntil: { $exists: false } }), 25 - joined);
  assert.ok(results.filter((r) => !r.ok).every((r) => r.error === 'seats_full'));
});

test('recruiter logins created together never exceed the licence', opts, async () => {
  const org = await newOrg({ recruiters: 2, students: 5 });
  await user({ role: 'recruiter', orgId: org._id });
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => createRecruiter(db, org, { name: 'R', email: `r${i}.${org._id}@example.test`, password: 'password1' })));
  const made = results.filter((r) => r.ok).length;
  assert.ok(made <= 1, `${made} created`);
  assert.equal(await col('users').countDocuments({ orgId: org._id, role: 'recruiter' }), 1 + made);
});
