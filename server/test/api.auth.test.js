// Authentication, roles and organization scoping through the real routes. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
before(async () => {
  if (!dbTest.skip) api = await startApi({ env: { ADMIN_EMAIL: 'owner@example.test', ADMIN_PASSWORD: 'owner-password' } });
});
after(async () => api?.close());

const signupBody = (extra = {}) => ({ name: 'Asha Rao', email: `asha_${new ObjectId()}@example.test`, year: '3', department: 'CSE', enrollmentNo: 'E1', password: 'secret123', ...extra });

test('signup validates input, refuses a taken email, and the new candidate can sign in', dbTest, async () => {
  assert.equal((await api.call('POST', '/api/auth/signup', signupBody({ password: '123' }))).status, 400);
  const body = signupBody();
  const created = await api.call('POST', '/api/auth/signup', body);
  assert.equal(created.status, 201);
  assert.equal(created.body.user.role, 'candidate');
  assert.equal(created.body.user.freeTrial, true);
  assert.equal(created.body.user.passwordHash, undefined, 'the hash never leaves the server');
  assert.equal((await api.call('POST', '/api/auth/signup', { ...body, email: body.email.toUpperCase() })).status, 409);

  assert.equal((await api.call('POST', '/api/auth/login', { email: body.email, password: 'wrong-one' })).status, 401);
  const login = await api.call('POST', '/api/auth/login', { email: ` ${body.email.toUpperCase()} `, password: body.password });
  assert.equal(login.status, 200);
  const me = await api.call('GET', '/api/auth/me', undefined, login.body.token);
  assert.equal(me.body.user.email, body.email);
});

test('a wrong institution code leaves no account behind', dbTest, async () => {
  const body = signupBody({ institutionCode: 'NOPE1234' });
  assert.equal((await api.call('POST', '/api/auth/signup', body)).status, 400);
  assert.equal(await api.db.collection('users').countDocuments({ email: body.email }), 0);
});

test('tokens are required and checked', dbTest, async () => {
  assert.equal((await api.call('GET', '/api/auth/me')).status, 401);
  assert.equal((await api.call('GET', '/api/auth/me', undefined, 'not-a-jwt')).status, 401);
});

test('the platform admin and an institution recruiter sign in; candidates cannot use the console', dbTest, async () => {
  const owner = await api.call('POST', '/api/auth/recruiter-login', { id: ' Owner@Example.test ', password: 'owner-password' });
  assert.equal(owner.status, 200);
  assert.equal((await api.call('POST', '/api/auth/recruiter-login', { id: 'owner@example.test', password: 'nope' })).status, 401);

  const cand = await api.candidate();
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, cand)).status, 403);
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, owner.body.token)).status, 200);
});

test('a recruiter sees and deletes only their own institution\'s students', dbTest, async () => {
  const orgA = await api.org();
  const orgB = await api.org();
  const recA = await api.recruiter(orgA);
  const mine = await api.candidate({ orgId: orgA._id });
  const theirs = await api.candidate({ orgId: orgB._id });

  const overview = await api.call('GET', '/api/admin/overview', undefined, recA);
  const ids = overview.body.candidates.map((c) => c.id);
  assert.ok(ids.includes(String(mine._id)));
  assert.ok(!ids.includes(String(theirs._id)));

  assert.equal((await api.call('DELETE', `/api/admin/candidates/${theirs._id}`, undefined, recA)).status, 404);
  assert.ok(await api.db.collection('users').findOne({ _id: theirs._id }), 'the other institution\'s student is untouched');
  assert.equal((await api.call('DELETE', `/api/admin/candidates/${mine._id}`, undefined, recA)).status, 200);
});

test('a removed recruiter\'s token stops working at once, and an expired licence blocks the console', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, rec)).status, 200);
  await api.db.collection('users').deleteOne({ _id: rec._id });
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, rec)).status, 401);

  const lapsed = await api.org({ validUntil: new Date(Date.now() - 86_400_000) });
  const lapsedRec = await api.recruiter(lapsed);
  const r = await api.call('GET', '/api/admin/overview', undefined, lapsedRec);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'licence_expired');
  assert.equal((await api.call('GET', '/api/org', undefined, lapsedRec)).status, 200, 'the licence page stays reachable to renew');
});

test('concurrent recruiter creation never exceeds the licensed seats', dbTest, async () => {
  const org = await api.org({ seats: { recruiters: 2, students: 10 } });
  const first = await api.recruiter(org);
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => api.call('POST', '/api/org/recruiters', { name: `R${i}`, email: `r${i}_${org._id}@example.test`, password: 'password123' }, first)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.body.error === 'seats_full'));
  assert.equal(await api.db.collection('users').countDocuments({ orgId: org._id, role: 'recruiter' }), 2);
});

test('concurrent students joining by code never exceed the student seats', dbTest, async () => {
  const org = await api.org({ seats: { recruiters: 2, students: 3 } });
  const students = await Promise.all(Array.from({ length: 8 }, () => api.candidate()));
  const results = await Promise.all(students.map((s) => api.call('POST', '/api/org/join', { code: org.joinCode }, s)));
  assert.equal(results.filter((r) => r.status === 200).length, 3);
  assert.equal(await api.db.collection('users').countDocuments({ orgId: org._id, role: 'candidate' }), 3);
});
