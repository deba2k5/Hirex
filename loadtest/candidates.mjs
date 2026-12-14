#!/usr/bin/env node
// Load test: N concurrent "candidates" taking an exam against a running Hirex API.
//
//   node loadtest/candidates.mjs --base http://localhost --vus 1000 --duration 120
//
// Each virtual candidate signs in (accounts are shared round-robin, created up front), opens a section,
// loads its question set, then loops like a real exam tab: heartbeat, autosave answers, the occasional
// proctoring flag and session refresh, with human think time between actions.
// Prints latency percentiles per step and the error rate; exits 1 if the thresholds fail.
// Test accounts are named "Load Test" (@example.test) and are deleted at the end when admin
// credentials are available (ADMIN_EMAIL / ADMIN_PASSWORD in the environment).

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = (args.base ?? process.env.BASE_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const VUS = Number(args.vus ?? 200);
const DURATION = Number(args.duration ?? 60) * 1000;
const RAMP = Number(args['ramp'] ?? Math.min(30, Math.round(DURATION / 4000))) * 1000;
const ACCOUNTS = Number(args.accounts ?? Math.max(10, Math.min(100, Math.round(VUS / 10))));
const SECTION = args.section ?? 'aptitude';
const THINK = [Number(args['think-min'] ?? 2), Number(args['think-max'] ?? 6)];
const P95_MAX = Number(args['p95-max'] ?? 1500);
const ERR_MAX = Number(args['err-max'] ?? 1);
const KEEP = args.keep === 'true';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

/* ------------------------------------------------------------------ stats */
const stats = new Map();
let inFlight = 0;
let peakInFlight = 0;
function record(step, ms, ok, status) {
  if (!stats.has(step)) stats.set(step, { lat: [], ok: 0, fail: 0, codes: {} });
  const s = stats.get(step);
  s.lat.push(ms);
  ok ? s.ok++ : s.fail++;
  s.codes[status] = (s.codes[status] ?? 0) + 1;
}
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
};

async function call(step, method, path, { token, body, expect = [200, 201] } = {}) {
  const t = performance.now();
  inFlight++;
  peakInFlight = Math.max(peakInFlight, inFlight);
  let status = 0;
  let data = null;
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    status = res.status;
    data = await res.json().catch(() => null);
  } catch (err) {
    status = err?.name === 'TimeoutError' ? 'timeout' : 'neterr';
  } finally {
    inFlight--;
  }
  record(step, performance.now() - t, expect.includes(status), status);
  return { status, data };
}

/* ------------------------------------------------------------------ setup */
const stamp = Date.now();
const accounts = [];
async function setup() {
  process.stdout.write(`creating ${ACCOUNTS} test accounts… `);
  const batch = 10;
  for (let i = 0; i < ACCOUNTS; i += batch) {
    await Promise.all(Array.from({ length: Math.min(batch, ACCOUNTS - i) }, async (_, k) => {
      const n = i + k;
      const email = `load.${stamp}.${n}@example.test`;
      const { data } = await call('setup:signup', 'POST', '/api/auth/signup', {
        body: { name: 'Load Test', email, year: '3', department: 'CSE', enrollmentNo: `LT${stamp}${n}`, password: `Load-${stamp}-${n}` },
      });
      if (!data?.token) return;
      const s = await call('setup:session', 'POST', '/api/exam/sessions', { token: data.token, body: { section: SECTION } });
      const sessionId = s.data?.sessionId;
      // build the question set once per account (the first call may write fresh questions)
      const q = sessionId ? await call('setup:questions', 'GET', `/api/exam/sessions/${sessionId}/questions?round=${SECTION}`, { token: data.token }) : null;
      accounts.push({ email, password: `Load-${stamp}-${n}`, token: data.token, sessionId, questionIds: (q?.data?.questions ?? []).map((x) => x.id) });
    }));
  }
  console.log(`${accounts.length} ready`);
  if (!accounts.length) throw new Error('could not create any account: is the API up and the database reachable?');
}

/* ------------------------------------------------------------------ one virtual candidate */
let stopAt = 0;
async function candidate(i) {
  const acc = accounts[i % accounts.length];
  await sleep(rnd(0, RAMP)); // ramp up
  // sign-in burst: everyone logs in at the start of a drive
  const login = await call('login', 'POST', '/api/auth/login', { body: { email: acc.email, password: acc.password } });
  const token = login.data?.token ?? acc.token;
  await call('me', 'GET', '/api/auth/me', { token });
  await call('companies', 'GET', '/api/companies', { token });
  await call('open section', 'POST', '/api/exam/sessions', { token, body: { section: SECTION } });
  await call('questions', 'GET', `/api/exam/sessions/${acc.sessionId}/questions?round=${SECTION}`, { token });
  let tick = 0;
  while (Date.now() < stopAt) {
    await sleep(rnd(THINK[0], THINK[1]) * 1000);
    if (Date.now() >= stopAt) break;
    tick++;
    const r = Math.random();
    if (tick % 5 === 0) await call('heartbeat', 'POST', '/api/auth/heartbeat', { token, body: { page: 'exam' } });
    else if (r < 0.6 && acc.questionIds.length) {
      const qid = acc.questionIds[Math.floor(Math.random() * acc.questionIds.length)];
      await call('save answer', 'POST', `/api/exam/sessions/${acc.sessionId}/responses`, { token, body: { responses: [{ questionId: qid, answer: 'A' }] } });
    } else if (r < 0.7) {
      await call('proctor flag', 'POST', `/api/exam/sessions/${acc.sessionId}/violations`, { token, body: { type: 'LOAD_TEST', severity: 'warning', message: 'load test event' } });
    } else {
      await call('session', 'GET', `/api/exam/sessions/${acc.sessionId}`, { token });
    }
  }
}

/* ------------------------------------------------------------------ cleanup */
async function cleanup() {
  if (KEEP) return console.log('keeping test accounts (--keep)');
  const id = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!id || !password) return console.log('ADMIN_EMAIL/ADMIN_PASSWORD not set: delete the "Load Test" accounts from the recruiter console');
  const { token } = await fetch(`${BASE}/api/auth/recruiter-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, password }) }).then((r) => r.json());
  const ov = await fetch(`${BASE}/api/admin/overview`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  const mine = (ov.candidates ?? []).filter((c) => c.name === 'Load Test' && String(c.email).startsWith(`load.${stamp}.`));
  let deleted = 0;
  for (let i = 0; i < mine.length; i += 5) {
    const res = await Promise.all(mine.slice(i, i + 5).map((c) => fetch(`${BASE}/api/admin/candidates/${c.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })));
    deleted += res.filter((r) => r.ok).length;
  }
  console.log(`cleanup: deleted ${deleted}/${mine.length} test accounts`);
}

/* ------------------------------------------------------------------ run */
console.log(`Hirex load test → ${BASE} · ${VUS} concurrent candidates · ${DURATION / 1000}s (+${RAMP / 1000}s ramp) · section ${SECTION}`);
await setup();
const t0 = Date.now();
stopAt = t0 + RAMP + DURATION;
const sampler = setInterval(() => {
  const all = [...stats.entries()].filter(([k]) => !k.startsWith('setup')).flatMap(([, s]) => s.lat);
  process.stdout.write(`\r  ${Math.round((Date.now() - t0) / 1000)}s · ${all.length} requests · in flight ${inFlight}   `);
}, 2000);
await Promise.all(Array.from({ length: VUS }, (_, i) => candidate(i)));
clearInterval(sampler);
const elapsed = (Date.now() - t0) / 1000;

console.log('\n');
const rows = [];
let total = 0;
let failed = 0;
const allLat = [];
for (const [step, s] of stats) {
  if (step.startsWith('setup')) continue;
  const n = s.ok + s.fail;
  total += n;
  failed += s.fail;
  allLat.push(...s.lat);
  rows.push({ step, requests: n, 'err %': ((s.fail / n) * 100).toFixed(2), 'p50 ms': Math.round(pct(s.lat, 50)), 'p95 ms': Math.round(pct(s.lat, 95)), 'p99 ms': Math.round(pct(s.lat, 99)), codes: JSON.stringify(s.codes) });
}
console.table(rows);
const errPct = total ? (failed / total) * 100 : 100;
const p95 = pct(allLat, 95);
console.log(`total ${total} requests in ${elapsed.toFixed(0)}s = ${(total / elapsed).toFixed(1)} req/s · peak in flight ${peakInFlight} · errors ${errPct.toFixed(2)}% · p95 ${Math.round(p95)} ms · p99 ${Math.round(pct(allLat, 99))} ms`);
const pass = errPct <= ERR_MAX && p95 <= P95_MAX;
console.log(pass ? `PASS (errors ≤ ${ERR_MAX}%, p95 ≤ ${P95_MAX} ms)` : `FAIL (thresholds: errors ≤ ${ERR_MAX}%, p95 ≤ ${P95_MAX} ms)`);
await cleanup().catch((e) => console.log('cleanup failed:', e.message));
process.exit(pass ? 0 : 1);
