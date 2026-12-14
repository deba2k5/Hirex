// k6 load test: concurrent candidates taking an exam.
//   k6 run -e BASE_URL=https://staging.example.com -e VUS=1000 -e DURATION=5m loadtest/k6-exam.js
// Accounts are created in setup() and shared round-robin; delete "Load Test" users afterwards
// from the recruiter console (or run loadtest/candidates.mjs, which cleans up itself).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE = (__ENV.BASE_URL || 'http://localhost').replace(/\/$/, '');
const VUS = Number(__ENV.VUS || 1000);
const SECTION = __ENV.SECTION || 'aptitude';
const ACCOUNTS = Number(__ENV.ACCOUNTS || Math.min(100, Math.max(10, Math.round(VUS / 10))));

export const options = {
  setupTimeout: '5m',
  scenarios: {
    exam_drive: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP || '1m', target: VUS },          // everyone arrives
        { duration: __ENV.DURATION || '5m', target: VUS },      // the exam itself
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:core}': ['p(95)<1500', 'p(99)<3000'],
    login_ok: ['rate>0.99'],
  },
};

const loginOk = new Rate('login_ok');
const saveLatency = new Trend('save_answer_ms', true);
const json = { headers: { 'content-type': 'application/json' } };
const auth = (t) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, tags: { kind: 'core' } });

export function setup() {
  const stamp = Date.now();
  const accounts = [];
  for (let i = 0; i < ACCOUNTS; i++) {
    const email = `load.${stamp}.${i}@example.test`;
    const password = `Load-${stamp}-${i}`;
    const r = http.post(`${BASE}/api/auth/signup`, JSON.stringify({ name: 'Load Test', email, year: '3', department: 'CSE', enrollmentNo: `LT${stamp}${i}`, password }), json);
    const token = r.json('token');
    if (!token) continue;
    const s = http.post(`${BASE}/api/exam/sessions`, JSON.stringify({ section: SECTION }), auth(token));
    const sessionId = s.json('sessionId');
    const q = http.get(`${BASE}/api/exam/sessions/${sessionId}/questions?round=${SECTION}`, { ...auth(token), timeout: '300s' });
    const questionIds = (q.json('questions') || []).map((x) => x.id);
    accounts.push({ email, password, sessionId, questionIds });
  }
  return { accounts };
}

export default function (data) {
  const acc = data.accounts[(__VU - 1) % data.accounts.length];
  if (__ITER === 0) {
    const login = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: acc.email, password: acc.password }), { ...json, tags: { kind: 'core' } });
    loginOk.add(login.status === 200);
    acc.token = login.json('token');
    http.get(`${BASE}/api/auth/me`, auth(acc.token));
    http.get(`${BASE}/api/companies`, auth(acc.token));
    http.post(`${BASE}/api/exam/sessions`, JSON.stringify({ section: SECTION }), auth(acc.token));
    http.get(`${BASE}/api/exam/sessions/${acc.sessionId}/questions?round=${SECTION}`, auth(acc.token));
  }
  const token = acc.token;
  if (!token) return sleep(5);
  sleep(2 + Math.random() * 4);
  const r = Math.random();
  if (r < 0.2) {
    check(http.post(`${BASE}/api/auth/heartbeat`, JSON.stringify({ page: 'exam' }), auth(token)), { heartbeat: (x) => x.status === 200 });
  } else if (r < 0.8 && acc.questionIds.length) {
    const qid = acc.questionIds[Math.floor(Math.random() * acc.questionIds.length)];
    const res = http.post(`${BASE}/api/exam/sessions/${acc.sessionId}/responses`, JSON.stringify({ responses: [{ questionId: qid, answer: 'A' }] }), auth(token));
    saveLatency.add(res.timings.duration);
    check(res, { 'answer saved': (x) => x.status === 200 });
  } else if (r < 0.9) {
    http.post(`${BASE}/api/exam/sessions/${acc.sessionId}/violations`, JSON.stringify({ type: 'LOAD_TEST', severity: 'warning', message: 'load test event' }), auth(token));
  } else {
    check(http.get(`${BASE}/api/exam/sessions/${acc.sessionId}`, auth(token)), { session: (x) => x.status === 200 });
  }
}
