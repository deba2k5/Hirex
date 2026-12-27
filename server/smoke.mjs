/**
 * Backend smoke test: walks the whole candidate + recruiter flow against a running API.
 *
 *   npm run server          # in one terminal
 *   npm run smoke           # in another
 *
 * It creates a throwaway candidate and deletes it (and everything it created) at the end.
 * Override the target with API=https://your-host  node server/smoke.mjs
 */
import 'dotenv/config';

const API = (process.env.API || `http://localhost:${process.env.PORT || 8787}`).replace(/\/$/, '');
const ADMIN_ID = process.env.ADMIN_EMAIL || 'admin@gmail.com';
const ADMIN_PW = process.env.ADMIN_PASSWORD || 'admin123';

let passed = 0;
let failed = 0;
const failures = [];

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  return { status: res.status, data };
}

function check(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `  -> ${detail}` : ''}`);
  }
}

const stamp = Date.now();
const email = `smoke.${stamp}@example.com`;
const password = 'Passw0rd!';
let candidateToken;
let candidateId;
let adminToken;
let sessionId;

console.log(`Hirex API smoke test against ${API}\n`);

try {
  console.log('Server');
  let r = await call('GET', '/api/health');
  check('health check responds', r.status === 200 && r.data?.ok === true, `HTTP ${r.status}`);

  console.log('\nCandidate accounts');
  r = await call('POST', '/api/auth/signup', { body: { name: 'Smoke Test', email, year: '3', department: 'CSE', enrollmentNo: `SMK${stamp}`, password } });
  check('candidate can sign up', r.status === 201 && !!r.data?.token, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  candidateToken = r.data?.token;
  candidateId = r.data?.user?.id;
  check('new account is a candidate', r.data?.user?.role === 'candidate');

  r = await call('POST', '/api/auth/signup', { body: { name: 'Smoke Test', email, year: '3', department: 'CSE', enrollmentNo: 'X', password } });
  check('duplicate email is rejected', r.status === 409, `HTTP ${r.status}`);

  r = await call('POST', '/api/auth/signup', { body: { name: 'No Password', email: `x${stamp}@example.com` } });
  check('incomplete sign-up is rejected', r.status === 400, `HTTP ${r.status}`);

  r = await call('POST', '/api/auth/login', { body: { email, password } });
  check('candidate can log in', r.status === 200 && !!r.data?.token, `HTTP ${r.status}`);
  candidateToken = r.data?.token ?? candidateToken;

  r = await call('POST', '/api/auth/login', { body: { email, password: 'wrong-password' } });
  check('wrong password is rejected', r.status === 401, `HTTP ${r.status}`);

  r = await call('GET', '/api/auth/me', { token: candidateToken });
  check('token resolves to the profile', r.status === 200 && r.data?.user?.email === email, `HTTP ${r.status}`);

  r = await call('GET', '/api/auth/me');
  check('profile needs a token', r.status === 401, `HTTP ${r.status}`);

  console.log('\nCompanies and questions');
  r = await call('GET', '/api/companies');
  const companies = r.data?.companies ?? [];
  check('companies are seeded', r.status === 200 && companies.length > 0, `found ${companies.length}`);
  const company = companies.find((c) => c.slug === 'general') ?? companies[0];

  r = await call('GET', `/api/companies/${company?.id}`);
  check('single company loads', r.status === 200, `HTTP ${r.status}`);

  let question;
  for (const round of ['aptitude', 'english', 'technical']) {
    r = await call('GET', `/api/question-bank?companyId=${company?.id}&round=${round}`);
    const qs = r.data?.questions ?? [];
    check(`question bank has ${round} questions`, r.status === 200 && qs.length > 0, `found ${qs.length}`);
    question = question ?? { ...qs[0], round };
  }

  console.log('\nFace enrolment');
  const embedding = Array.from({ length: 128 }, (_, i) => Math.sin(i + 1) * 0.1);
  r = await call('POST', '/api/face/enroll', { token: candidateToken, body: { embedding } });
  check('face can be enrolled', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', '/api/face/enroll', { token: candidateToken, body: { embedding: [1, 2, 3] } });
  check('bad embedding is rejected', r.status === 400, `HTTP ${r.status}`);
  r = await call('POST', '/api/face/enroll', { token: candidateToken, body: { embedding: embedding.map((n) => -n) } });
  check('an enrolled face cannot be replaced', r.status === 409, `HTTP ${r.status}`);
  r = await call('POST', '/api/face/match', { token: candidateToken, body: { embedding } });
  check('same face matches', r.status === 200 && r.data?.match === true, `HTTP ${r.status} ${JSON.stringify(r.data)}`);

  console.log('\nExam session');
  r = await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section: 'aptitude' } });
  check('exam session can be created', (r.status === 201 || r.status === 200) && !!r.data?.sessionId, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  sessionId = r.data?.sessionId;

  r = await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section: 'aptitude' } });
  check('asking again resumes the same session', r.data?.sessionId === sessionId, 'got a different session');

  r = await call('GET', `/api/exam/sessions/${sessionId}`, { token: candidateToken });
  check('session can be read', r.status === 200, `HTTP ${r.status}`);

  r = await call('POST', `/api/exam/sessions/${sessionId}/responses`, {
    token: candidateToken,
    body: { responses: [{ questionId: question.id, round: question.round, answer: question.correctAnswer ?? 'answer', score: question.points ?? 1 }] },
  });
  check('answers can be saved', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`);

  r = await call('POST', `/api/exam/sessions/${sessionId}/violations`, {
    token: candidateToken,
    body: { type: 'TAB_SWITCH', severity: 'medium', message: 'smoke test violation' },
  });
  check('proctoring violation is recorded', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data)}`);

  r = await call('POST', `/api/exam/sessions/${sessionId}/round-score`, { token: candidateToken, body: { round: 'aptitude', score: 5, pct: 50 } });
  check('round score can be saved', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data)}`);

  r = await call('GET', `/api/exam/sessions/${sessionId}/report`, { token: candidateToken });
  check('report loads', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);

  r = await call('GET', '/api/exam/reports', { token: candidateToken });
  check('report list loads', r.status === 200, `HTTP ${r.status}`);

  console.log('\nAll six sections, face gate, CV, recordings');
  let tiId, enId;
  for (const section of ['english', 'ai_technical', 'coding1', 'coding2', 'technical_interview']) {
    r = await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section } });
    check(`${section} session can be created`, (r.status === 201 || r.status === 200) && !!r.data?.sessionId, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
    if (section === 'technical_interview') tiId = r.data?.sessionId;
    if (section === 'english') enId = r.data?.sessionId;
  }
  r = await call('POST', `/api/exam/sessions/${tiId}/unlock`, { token: candidateToken, body: { embedding, livenessPassed: true } });
  check('face gate refuses an already-started session', r.status === 400 && r.data?.error === 'invalid_session', `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', `/api/exam/sessions/${tiId}/cv`, { token: candidateToken, body: { fileName: 'cv.txt', text: 'Experienced engineer. Skills: JavaScript, React, Node.js, MongoDB. Projects: built a proctoring platform.' } });
  check('CV text can be uploaded', r.status === 200 || r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 150)}`);
  r = await call('POST', `/api/exam/sessions/${enId}/speaking-recordings`, { token: candidateToken, body: { questionId: question.id, mediaBase64: 'AAAA', contentType: 'video/webm' } });
  check('speaking recording can be stored', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', `/api/exam/sessions/${tiId}/voice-recordings`, { token: candidateToken, body: { questionId: question.id, mediaBase64: 'AAAA', contentType: 'audio/webm' } });
  check('voice recording can be stored', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', `/api/exam/sessions/${enId}/auto-submit`, { token: candidateToken });
  check('auto-submit works', r.status === 200, `HTTP ${r.status}`);
  console.log('\nCode runner and judge');
  r = await call('POST', '/api/code/run', { token: candidateToken, body: { language: 'Python', code: 'print(int(input()) * 2)', stdin: '21\n' } });
  check('code can be run', r.status === 200 && r.data?.stdout?.trim() === '42', `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', '/api/code/run', { body: { language: 'Python', code: 'print(1)' } });
  check('running code needs a login', r.status === 401, `HTTP ${r.status}`);
  const codingQs = (await call('GET', `/api/question-bank?companyId=${company.id}&round=coding1`)).data?.questions ?? [];
  const cs = await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section: 'coding1' } });
  check('coding questions have multi-line starter code', (codingQs[0]?.starterCode?.Python ?? '').includes('\n'));
  r = await call('POST', '/api/code/judge', { token: candidateToken, body: { sessionId: cs.data?.sessionId, questionId: codingQs[0]?.id, language: 'Python', code: '', samplesOnly: true } });
  check('empty code scores zero', r.status === 200 && r.data?.passed === 0 && r.data?.total > 0, `HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);

  console.log('\nScoring and answer keys');
  const keyed = (await call('GET', `/api/question-bank?companyId=${company.id}&round=aptitude`)).data?.questions ?? [];
  check('question API never sends answer keys', keyed.length > 0 && keyed.every((x) => x.correctAnswer == null));
  const guessSession = (await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section: 'english' } })).data?.sessionId;
  const eq = ((await call('GET', `/api/question-bank?companyId=${company.id}&round=english`)).data?.questions ?? []).find((x) => x.qtype === 'mcq');
  if (eq && guessSession) {
    await call('POST', `/api/exam/sessions/${guessSession}/responses`, { token: candidateToken, body: { responses: [{ questionId: eq.id, round: 'english', answer: 'not a real option', score: 9999 }] } });
    const rep = (await call('GET', `/api/exam/sessions/${guessSession}/report`, { token: candidateToken })).data?.report;
    const row = rep?.questions?.find((x) => x.id === eq.id);
    check('a score claimed by the browser is ignored', row && row.score === 0, JSON.stringify(row));
    check('answer key stays hidden while the exam is running', row && row.correctAnswer === null);
  }
  const cq = ((await call('GET', `/api/question-bank?companyId=${company.id}&round=coding1`)).data?.questions ?? [])[0];
  const cj = await call('POST', '/api/exam/sessions', { token: candidateToken, body: { companyId: company.id, section: 'coding1' } });
  const judged = await call('POST', '/api/code/judge', { token: candidateToken, body: { sessionId: cj.data?.sessionId, questionId: cq?.id, language: 'Python', code: 'print(0)' } });
  check('coding judge reports public and hidden tests separately', judged.status === 200 && judged.data?.summary?.public?.total > 0 && judged.data?.summary?.hidden?.total > 0, JSON.stringify(judged.data?.summary));

  console.log('\nPresence');
  r = await call('POST', '/api/auth/heartbeat', { token: candidateToken, body: { page: 'select_company' } });
  check('candidate heartbeat is accepted', r.status === 200, `HTTP ${r.status}`);

  console.log('\nRecruiter');
  r = await call('POST', '/api/auth/recruiter-login', { body: { id: ADMIN_ID, password: ADMIN_PW } });
  check('recruiter can log in', r.status === 200 && r.data?.user?.role === 'recruiter', `HTTP ${r.status}`);
  adminToken = r.data?.token;

  r = await call('POST', '/api/auth/recruiter-login', { body: { id: ADMIN_ID, password: 'wrong' } });
  check('recruiter wrong password is rejected', r.status === 401, `HTTP ${r.status}`);

  r = await call('GET', '/api/admin/overview', { token: adminToken });
  check('recruiter overview loads', r.status === 200, `HTTP ${r.status}`);
  const seen = JSON.stringify(r.data ?? {}).includes(email);
  check('overview lists the new candidate', seen, 'candidate not found in the overview');
  check('overview counts the candidate as live', (r.data?.analytics?.liveCandidates ?? 0) >= 1, JSON.stringify(r.data?.analytics));

  r = await call('GET', '/api/admin/overview', { token: candidateToken });
  check('a candidate cannot open the recruiter overview', r.status === 403 || r.status === 401, `HTTP ${r.status}`);
} catch (err) {
  failed++;
  failures.push('unexpected error');
  console.log(`  FAIL  unexpected error: ${err?.message ?? err}`);
} finally {
  console.log('\nCleanup');
  if (candidateId && adminToken) {
    const r = await call('DELETE', `/api/admin/candidates/${candidateId}`, { token: adminToken });
    check('test candidate and its data are deleted', r.status === 200 && r.data?.deleted === true, `HTTP ${r.status}`);
  } else {
    console.log('  (nothing to clean up)');
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log(`Failed: ${failures.join('; ')}`);
process.exit(failed ? 1 : 0);
