// Company drives: validation and automatic shortlisting (no database), and the drive routes (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { evaluateDrive, ineligibility, readDrive } from '../lib/drives.js';

test('readDrive validates company, role, CGPA and stages', () => {
  const ok = { company: 'Acme', role: 'Analyst', stages: [{ kind: 'section', section: 'aptitude', cutoff: 60 }] };
  assert.ok(readDrive(ok).value);
  assert.match(readDrive({ ...ok, company: 'A' }).error, /company/);
  assert.match(readDrive({ ...ok, stages: [] }).error, /at least one stage/);
  assert.match(readDrive({ ...ok, stages: [{ kind: 'section', section: 'astrology', cutoff: 50 }] }).error, /section/);
  assert.match(readDrive({ ...ok, stages: [{ kind: 'exam', examId: 'nope', cutoff: 50 }] }).error, /exam/);
  assert.match(readDrive({ ...ok, stages: [{ kind: 'section', section: 'english', cutoff: 101 }] }).error, /cutoff/);
  assert.match(readDrive({ ...ok, eligibility: { minCgpa: 12 } }).error, /CGPA/);
  assert.deepEqual(readDrive({ ...ok, eligibility: { branches: 'CSE, ECE,CSE' } }).value.eligibility.branches, ['CSE', 'ECE']);
});

test('eligibility and automatic placement, with recruiter decisions on top', () => {
  const examId = new ObjectId();
  const drive = {
    eligibility: { branches: ['CSE', 'ECE'], batches: [], minCgpa: 7 },
    stages: [{ kind: 'section', section: 'aptitude', cutoff: 60 }, { kind: 'exam', examId, cutoff: 50 }],
    decisions: [{ email: 'd@x', decision: 'include', note: 'Strong project work', at: new Date() }],
  };
  const st = (o) => ({ id: String(new ObjectId()), name: o.email, enrollmentNo: '', branch: 'CSE', batch: '2026', cgpa: 8, joined: true, attempts: 1, sections: {}, average: null, flags: 0, ...o });
  const a = st({ email: 'a@x', sections: { aptitude: 75 } });
  const b = st({ email: 'b@x', sections: { aptitude: 40 } });
  const c = st({ email: 'c@x', sections: { aptitude: 90 } });
  const d = st({ email: 'd@x', sections: { aptitude: 30 } });
  const e = st({ email: 'e@x', id: null, joined: false });
  const low = st({ email: 'low@x', cgpa: 6.5 });
  const me = st({ email: 'me@x', branch: 'ME' });
  assert.equal(ineligibility(low, drive.eligibility), 'cgpa');
  assert.equal(ineligibility(me, drive.eligibility), 'department');
  assert.equal(ineligibility(st({ email: 'n@x', cgpa: null }), drive.eligibility), 'cgpa', 'no CGPA on file fails a CGPA bar');
  const scores = new Map([[`${examId}:${a.id}`, 55], [`${examId}:${b.id}`, 90]]);
  const { rows, counts } = evaluateDrive(drive, [a, b, c, d, e, low, me], scores);
  const by = Object.fromEntries(rows.map((r) => [r.email, r]));
  assert.equal(by['a@x'].status, 'shortlisted');
  assert.equal(by['a@x'].driveScore, 65);
  assert.equal(by['b@x'].status, 'not_shortlisted', 'one missed cutoff is enough');
  assert.equal(by['c@x'].status, 'pending', 'the exam is still to be taken');
  assert.equal(by['d@x'].auto, 'not_shortlisted');
  assert.equal(by['d@x'].status, 'shortlisted', 'the recruiter included them');
  assert.equal(by['e@x'].status, 'not_joined');
  assert.equal(by['low@x'], undefined);
  assert.deepEqual(counts, { eligible: 5, shortlisted: 2, pending: 1, not_shortlisted: 1, not_joined: 1 });
  assert.deepEqual(rows.map((r) => r.status), ['shortlisted', 'shortlisted', 'pending', 'not_shortlisted', 'not_joined'], 'shortlisted first');
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

test('a placement cell runs a drive from roster to published shortlist', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const otherOrg = await api.org();
  const otherRec = await api.recruiter(otherOrg);
  const examId = new ObjectId();
  const foreignExam = new ObjectId();
  await api.db.collection('scheduledExams').insertMany([
    { _id: examId, orgId: org._id, title: 'Acme online test', status: 'published', startAt: new Date(), durationMin: 60 },
    { _id: foreignExam, orgId: otherOrg._id, title: 'Not yours', status: 'published', startAt: new Date(), durationMin: 60 },
  ]);
  const [asha, ravi, kiran] = await Promise.all(['asha', 'ravi', 'kiran'].map((n) => api.candidate({ orgId: org._id, email: `${n}@college.test` })));
  await api.call('POST', '/api/placement/import', { apply: true, csv: 'email,branch,batch,cgpa\nasha@college.test,CSE,2026,8.4\nravi@college.test,CSE,2026,7.9\nkiran@college.test,ME,2026,9.0\nmeera@college.test,CSE,2026,8.8\n' }, rec);
  await api.db.collection('examSessions').insertMany([
    { userId: asha._id, section: 'aptitude', status: 'submitted', aptitudePct: 80, startedAt: new Date(), endedAt: new Date() },
    { userId: asha._id, scheduledExamId: examId, status: 'submitted', scheduledPct: 70, startedAt: new Date(), endedAt: new Date() },
    { userId: ravi._id, section: 'aptitude', status: 'submitted', aptitudePct: 85, startedAt: new Date(), endedAt: new Date() },
    { userId: ravi._id, scheduledExamId: examId, status: 'submitted', scheduledPct: 40, startedAt: new Date(), endedAt: new Date() },
    { userId: kiran._id, section: 'aptitude', status: 'submitted', aptitudePct: 99, startedAt: new Date(), endedAt: new Date() },
  ]);

  const body = { company: 'Acme Analytics', role: 'Graduate Analyst', ctc: '6 LPA', eligibility: { branches: ['CSE'], minCgpa: 7.5 }, stages: [{ kind: 'section', section: 'aptitude', cutoff: 60 }, { kind: 'exam', examId: String(examId), cutoff: 50 }] };
  assert.equal((await api.call('POST', '/api/placement/drives', { ...body, stages: [{ kind: 'exam', examId: String(foreignExam), cutoff: 50 }] }, rec)).status, 400, 'another institution\'s exam cannot be a stage');
  const created = await api.call('POST', '/api/placement/drives', body, rec);
  assert.equal(created.status, 201);
  const id = created.body.drive.id;
  assert.equal(created.body.drive.stages[1].label, 'Acme online test');

  const detail = (await api.call('GET', `/api/placement/drives/${id}`, undefined, rec)).body;
  const by = Object.fromEntries(detail.candidates.map((r) => [r.email, r]));
  assert.equal(by['asha@college.test'].status, 'shortlisted');
  assert.deepEqual(by['asha@college.test'].stages.map((s) => s.pct), [80, 70]);
  assert.equal(by['ravi@college.test'].status, 'not_shortlisted');
  assert.equal(by['meera@college.test'].status, 'not_joined');
  assert.equal(by['kiran@college.test'], undefined, 'ME is not eligible');
  assert.deepEqual(detail.drive.counts, { eligible: 3, shortlisted: 1, pending: 0, not_shortlisted: 1, not_joined: 1 });

  const decide = (email, decision, note) => api.call('POST', `/api/placement/drives/${id}/decisions`, { email, decision, note }, rec);
  assert.equal((await decide('ravi@college.test', 'include', '')).status, 400, 'a reason is required');
  assert.equal((await decide('kiran@college.test', 'include', 'Great')).status, 404, 'not eligible');
  assert.equal((await decide('meera@college.test', 'include', 'Great')).status, 400, 'not joined yet');
  const inc = await decide('ravi@college.test', 'include', 'Missed the test by illness; strong interview');
  assert.equal(inc.status, 200);
  assert.equal(inc.body.candidate.status, 'shortlisted');
  assert.equal(inc.body.counts.shortlisted, 2);

  assert.equal((await api.call('GET', `/api/placement/drives/${id}`, undefined, otherRec)).status, 404, 'another institution cannot open it');
  assert.equal((await api.call('GET', '/api/placement/drives', undefined, otherRec)).body.drives.length, 0);

  const pub = await api.call('POST', `/api/placement/drives/${id}/publish`, undefined, rec);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.published.count, 2);
  assert.equal((await decide('ravi@college.test', null)).status, 409, 'frozen once published');
  assert.equal((await api.call('PUT', `/api/placement/drives/${id}`, body, rec)).status, 409);
  const after = (await api.call('GET', `/api/placement/drives/${id}`, undefined, rec)).body;
  assert.deepEqual(after.publishedEmails.sort(), ['asha@college.test', 'ravi@college.test']);
  assert.equal((await api.call('POST', `/api/placement/drives/${id}/reopen`, undefined, rec)).status, 200);
  assert.equal((await decide('ravi@college.test', null)).body.candidate.status, 'not_shortlisted', 'back to automatic');

  const list = (await api.call('GET', '/api/placement/drives', undefined, rec)).body.drives;
  assert.equal(list.length, 1);
  assert.equal(list[0].counts.shortlisted, 1);
  const actions = (await api.call('GET', '/api/admin/audit', undefined, rec)).body.events.map((e) => e.action).filter((a) => a.startsWith('drive.'));
  for (const a of ['drive.create', 'drive.include', 'drive.publish', 'drive.reopen', 'drive.decision_clear']) assert.ok(actions.includes(a), a);
  assert.equal((await api.call('DELETE', `/api/placement/drives/${id}`, undefined, rec)).status, 200);
});
