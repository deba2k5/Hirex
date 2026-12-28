import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { auth0Config, resolveCandidate } from '../routes/auth0.js';

const ISSUER = 'https://hirex.eu.auth0.com/';

// just enough of a users collection: dotted-path lookups, $set, and a unique email
function fakeDb(rows = []) {
  const users = rows.map((r) => ({ _id: new ObjectId(), ...r }));
  const get = (doc, path) => path.split('.').reduce((v, k) => v?.[k], doc);
  const matches = (doc, q) => Object.entries(q).every(([k, v]) => get(doc, k) === v);
  const col = {
    findOne: async (q) => users.find((u) => matches(u, q)) ?? null,
    updateOne: async (q, u) => {
      const doc = users.find((d) => matches(d, q));
      if (doc) Object.assign(doc, u.$set);
      return { matchedCount: doc ? 1 : 0 };
    },
    insertOne: async (doc) => {
      if (users.some((u) => u.email === doc.email)) throw Object.assign(new Error('dup'), { code: 11000 });
      users.push(doc);
      return { insertedId: doc._id };
    },
  };
  return { users, db: { collection: () => col } };
}

const claims = (over = {}) => ({ sub: 'auth0|abc', email: 'Asha@Example.com', email_verified: true, name: 'Asha Rao', ...over });

test('Auth0 sign-in is off until the domain, client id and secret are all set', () => {
  assert.equal(auth0Config({}), null);
  assert.equal(auth0Config({ AUTH0_DOMAIN: 'x.auth0.com', AUTH0_CLIENT_ID: 'id' }), null);
  assert.deepEqual(
    auth0Config({ AUTH0_DOMAIN: 'https://hirex.eu.auth0.com/', AUTH0_CLIENT_ID: ' id ', AUTH0_CLIENT_SECRET: 's' }),
    { domain: 'hirex.eu.auth0.com', issuer: ISSUER, clientId: 'id', clientSecret: 's' },
  );
});

test('a new person gets a candidate account that still needs its college details', async () => {
  const { db, users } = fakeDb();
  const r = await resolveCandidate(db, ISSUER, claims());
  assert.equal(r.created, true);
  assert.equal(users.length, 1);
  assert.equal(users[0].email, 'asha@example.com');
  assert.equal(users[0].role, 'candidate');
  assert.equal(users[0].passwordHash, null);
  assert.equal(users[0].emailVerified, true);
  assert.equal(users[0].freeTrial, true);
  assert.equal(users[0].enrollmentNo, '');
  assert.deepEqual([users[0].auth0.issuer, users[0].auth0.sub], ['https://hirex.eu.auth0.com', 'auth0|abc']);
});

test('the same Auth0 login comes back to the same account', async () => {
  const { db, users } = fakeDb();
  const first = await resolveCandidate(db, ISSUER, claims());
  const again = await resolveCandidate(db, ISSUER, claims({ email: 'changed@example.com' }));
  assert.equal(again.created, false);
  assert.equal(String(again.user._id), String(first.user._id));
  assert.equal(users.length, 1);
});

test('an existing candidate is linked only when Auth0 has verified the email', async () => {
  const { db, users } = fakeDb([{ email: 'asha@example.com', role: 'candidate', passwordHash: 'scrypt$x', emailVerified: false }]);
  assert.deepEqual(await resolveCandidate(db, ISSUER, claims({ email_verified: false })), { error: 'email_not_verified' });
  assert.equal(users[0].auth0, undefined);
  const r = await resolveCandidate(db, ISSUER, claims());
  assert.equal(r.created, false);
  assert.equal(users[0].auth0.sub, 'auth0|abc');
  assert.equal(users[0].emailVerified, true);
  assert.equal(users[0].passwordHash, 'scrypt$x'); // the password keeps working
});

test('recruiter accounts and accounts linked to another Auth0 login are never taken over', async () => {
  const rec = fakeDb([{ email: 'asha@example.com', role: 'recruiter' }]);
  assert.deepEqual(await resolveCandidate(rec.db, ISSUER, claims()), { error: 'account_conflict' });
  const other = fakeDb([{ email: 'asha@example.com', role: 'candidate', auth0: { issuer: 'https://hirex.eu.auth0.com', sub: 'google-oauth2|zzz' } }]);
  assert.deepEqual(await resolveCandidate(other.db, ISSUER, claims()), { error: 'account_conflict' });
  const linkedRecruiter = fakeDb([{ email: 'r@example.com', role: 'recruiter', auth0: { issuer: 'https://hirex.eu.auth0.com', sub: 'auth0|abc' } }]);
  assert.deepEqual(await resolveCandidate(linkedRecruiter.db, ISSUER, claims()), { error: 'account_conflict' });
});

test('a login without an email is refused', async () => {
  const { db, users } = fakeDb();
  assert.deepEqual(await resolveCandidate(db, ISSUER, claims({ email: undefined })), { error: 'email_not_verified' });
  assert.equal(users.length, 0);
});
