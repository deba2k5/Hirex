// Boots the real Express app against a throwaway MongoDB database, for route-level tests.
//   TEST_MONGODB_URI=mongodb://localhost:27017 npm test
// External services are never contacted: Judge0, Razorpay and Groq calls go to the fakes below, and any other
// outbound request fails the test. Without TEST_MONGODB_URI, tests that use `dbTest` are skipped.
import { ObjectId } from 'mongodb';
import jwt from 'jsonwebtoken';

export const dbTest = { skip: process.env.TEST_MONGODB_URI ? false : 'TEST_MONGODB_URI is not set' };
const realFetch = globalThis.fetch;
const b64 = (s) => Buffer.from(String(s ?? ''), 'utf8').toString('base64');
const unb64 = (s) => Buffer.from(String(s ?? ''), 'base64').toString('utf8');

/**
 * Judge0 stand-in. A program is a list of "stdin => stdout" lines (one per line) or "ECHO";
 * "COMPILE_ERROR" fails to compile. Deterministic and instant.
 */
export function fakeJudge(body) {
  const code = unb64(body.source_code);
  const stdin = unb64(body.stdin);
  if (code.includes('COMPILE_ERROR')) return { status: { id: 6, description: 'Compilation Error' }, compile_output: b64('error: expected ;') };
  let out = '';
  if (code.includes('ECHO')) out = stdin;
  for (const line of code.split('\n')) {
    const m = /^(.*?)\s*=>\s*(.*)$/.exec(line);
    if (m && stdin.trim() === m[1].trim()) out = `${m[2]}\n`;
  }
  return { status: { id: 3, description: 'Accepted' }, stdout: b64(out), time: '0.01' };
}

export async function startApi({ env = {} } = {}) {
  const uri = process.env.TEST_MONGODB_URI;
  Object.assign(process.env, {
    MONGODB_URI: uri,
    MONGODB_DB: `hirex_test_${new ObjectId()}`,
    JWT_SECRET: process.env.JWT_SECRET || 'test-secret',
    JUDGE0_URL: 'http://judge0.test',
    QUESTION_GENERATION: 'off',
    LOG_LEVEL: 'error',
    RAZORPAY_KEY_ID: 'rzp_test_fake',
    RAZORPAY_KEY_SECRET: 'fake-secret',
    ...env,
  });
  delete process.env.GROQ_API_KEY;
  delete process.env.APP_URL;
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_HOST;

  const outbound = [];
  const razorpay = { payments: new Map(), refunds: [], orders: 0 };
  let base = '';
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (base && url.startsWith(base)) return realFetch(input, init);
    outbound.push(url);
    if (url.startsWith('http://judge0.test/')) return Response.json(fakeJudge(JSON.parse(init.body)));
    if (url.startsWith('https://api.razorpay.com/v1/')) {
      const path = url.slice('https://api.razorpay.com/v1'.length);
      if (path === '/orders') return Response.json({ id: `order_fake_${++razorpay.orders}_${Date.now()}` });
      const pay = /^\/payments\/([^/]+)$/.exec(path);
      if (pay) {
        const p = razorpay.payments.get(decodeURIComponent(pay[1]));
        return p ? Response.json(p) : Response.json({ error: { description: 'not found' } }, { status: 404 });
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(path);
      if (refund) {
        const body = JSON.parse(init.body || '{}');
        const r = { id: `rfnd_${razorpay.refunds.length + 1}`, payment_id: decodeURIComponent(refund[1]), amount: body.amount, status: 'processed', speed_processed: 'normal' };
        razorpay.refunds.push(r);
        return Response.json(r);
      }
    }
    throw new Error(`unexpected outbound request in a test: ${url}`);
  };

  const { getDb, closeDb } = await import('../../db.js');
  const db = await getDb();
  await db.collection('users').createIndex({ email: 1 }, { unique: true, sparse: true });
  const { ensureBillingIndexes } = await import('../../lib/razorpay.js');
  await ensureBillingIndexes(db);
  const { default: app } = await import('../../app.js');
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;

  const token = (u) => jwt.sign(
    { sub: String(u._id), role: u.role, ...(u.role === 'recruiter' && u.orgId ? { org: String(u.orgId) } : {}) },
    process.env.JWT_SECRET,
    { expiresIn: '1h' },
  );
  /** call('POST', '/api/...', body, user) -> { status, body, headers } */
  async function call(method, path, body, user) {
    const headers = { 'content-type': 'application/json' };
    if (user) headers.authorization = `Bearer ${typeof user === 'string' ? user : token(user)}`;
    const res = await realFetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  let seq = 0;
  async function candidate(fields = {}) {
    const _id = new ObjectId();
    const doc = { _id, email: `cand${++seq}_${_id}@example.test`, displayName: `Candidate ${seq}`, role: 'candidate', createdAt: new Date(), ...fields };
    await db.collection('users').insertOne(doc);
    return doc;
  }
  async function org(fields = {}) {
    const doc = {
      _id: new ObjectId(), name: `Org ${++seq}`, plan: 'ent_year', seats: { recruiters: 2, students: 10 },
      joinCode: `J${String(new ObjectId()).slice(-9).toUpperCase()}`, validUntil: new Date(Date.now() + 30 * 86_400_000), createdAt: new Date(), ...fields,
    };
    await db.collection('organizations').insertOne(doc);
    return doc;
  }
  async function recruiter(orgDoc, fields = {}) {
    const _id = new ObjectId();
    const doc = { _id, email: `rec${++seq}_${_id}@example.test`, displayName: `Recruiter ${seq}`, role: 'recruiter', orgId: orgDoc?._id ?? undefined, createdAt: new Date(), ...fields };
    if (!orgDoc) delete doc.orgId;
    await db.collection('users').insertOne(doc);
    return doc;
  }
  /** The env-configured platform admin (no organization). */
  const platformAdmin = { _id: new ObjectId('000000000000000000000001'), role: 'recruiter' };
  async function generalCompany() {
    const existing = await db.collection('companies').findOne({ slug: 'general' });
    if (existing) return existing;
    const doc = { _id: new ObjectId(), slug: 'general', name: 'General', isActive: true };
    await db.collection('companies').insertOne(doc);
    return doc;
  }

  async function close() {
    server.close();
    await db.dropDatabase().catch(() => {});
    await closeDb();
    globalThis.fetch = realFetch;
  }
  return { base, db, call, token, candidate, org, recruiter, platformAdmin, generalCompany, outbound, razorpay, close };
}
