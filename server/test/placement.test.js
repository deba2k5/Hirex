// Placement roster parsing and summaries (no database), and the dashboard routes (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { departmentSummary, filterStudents, parseRoster, splitCsv } from '../lib/placement.js';

test('splitCsv handles quotes, doubled quotes, newlines in cells, CRLF and semicolons', () => {
  assert.deepEqual(splitCsv('a,b\r\n"x, y","say ""hi"""\n"multi\nline";z\n\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', 'z']]);
});

test('parseRoster maps common headers, validates rows and keeps the last row per email', () => {
  const csv = '\uFEFFEmail ID,Student Name,Roll No,Dept,Passing Year,CGPA\n'
    + 'A@X.edu,Asha,21CS1,CSE,2026,8.75\n'
    + 'bad-email,Bo,21CS2,CSE,2026,7\n'
    + 'c@x.edu,Chen,21EC3,ECE,2027,11\n'
    + 'd@x.edu,Dev,21ME4,ME,2026,\n'
    + 'a@x.edu,Asha R,21CS1,CSE,2026,"8,9"\n';
  const r = parseRoster(csv);
  assert.deepEqual(r.columns.sort(), ['batch', 'branch', 'cgpa', 'email', 'enrollmentNo', 'name']);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows.find((x) => x.email === 'a@x.edu'), { email: 'a@x.edu', name: 'Asha R', enrollmentNo: '21CS1', branch: 'CSE', batch: '2026', cgpa: 8.9 });
  assert.equal(r.rows.find((x) => x.email === 'd@x.edu').cgpa, null);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4]);
  assert.match(parseRoster('name,branch\nA,CSE').errors[0].message, /email/);
  assert.match(parseRoster('').errors[0].message, /empty/);
});

test('filters and department averages', () => {
  const s = (o) => ({ name: '', email: '', enrollmentNo: '', branch: 'CSE', batch: '2026', cgpa: null, joined: true, attempts: 1, sections: {}, average: null, flags: 0, ...o });
  const students = [
    s({ name: 'A', cgpa: 9, average: 80, sections: { aptitude: 80 } }),
    s({ name: 'B', cgpa: 7, average: 60, sections: { aptitude: 60, english: 60 } }),
    s({ name: 'C', branch: 'ECE', batch: '2027', cgpa: 8, average: 50, sections: { english: 50 } }),
    s({ name: 'D', branch: 'ECE', joined: false, attempts: 0 }),
  ];
  assert.deepEqual(filterStudents(students, { minCgpa: '7.5' }).map((x) => x.name), ['A', 'C']);
  assert.deepEqual(filterStudents(students, { branch: 'ECE', status: 'not_joined' }).map((x) => x.name), ['D']);
  assert.deepEqual(filterStudents(students, { batch: '2026', maxCgpa: '8' }).map((x) => x.name), ['B']);
  assert.deepEqual(filterStudents(students, { q: 'c' }).map((x) => x.name), ['C']);
  const { departments, overall } = departmentSummary(students);
  const cse = departments.find((d) => d.branch === 'CSE');
  assert.deepEqual({ n: cse.students, avg: cse.averageScore, cgpa: cse.averageCgpa, apt: cse.sections.aptitude }, { n: 2, avg: 70, cgpa: 8, apt: 70 });
  const ece = departments.find((d) => d.branch === 'ECE');
  assert.deepEqual({ n: ece.students, joined: ece.joined, attempted: ece.attempted }, { n: 2, joined: 1, attempted: 1 });
  assert.equal(overall.students, 4);
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

test('a placement cell imports its roster and filters its own students only', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const asha = await api.candidate({ orgId: org._id, email: 'asha@college.test', department: 'Computer Science' });
  await api.candidate({ email: 'outsider@else.test' });
  const s1 = new ObjectId();
  await api.db.collection('examSessions').insertMany([
    { _id: s1, userId: asha._id, section: 'aptitude', status: 'submitted', aptitudePct: 72, startedAt: new Date(), endedAt: new Date() },
    { userId: asha._id, section: 'aptitude', status: 'submitted', aptitudePct: 90, startedAt: new Date(), endedAt: new Date() },
    { userId: asha._id, section: 'english', status: 'in_progress', englishPct: 10, startedAt: new Date() },
  ]);
  await api.db.collection('violations').insertMany([
    { sessionId: s1, userId: asha._id, type: 'TAB' },
    { sessionId: s1, userId: asha._id, type: 'TAB', review: { status: 'dismissed' } },
  ]);

  const csv = 'email,name,enrollment no,branch,batch,cgpa\nasha@college.test,Asha Rao,21CS001,CSE,2026,8.7\nravi@college.test,Ravi,21EC002,ECE,2026,6.9\noutsider@else.test,Out,X,CSE,2026,9\nnope,,,,,\n';
  assert.equal((await api.call('POST', '/api/placement/import', { csv: 'name\nA' }, rec)).status, 400);
  const check = await api.call('POST', '/api/placement/import', { csv }, rec);
  assert.equal(check.status, 200);
  assert.equal(check.body.applied, false);
  assert.deepEqual(check.body.summary, { rows: 3, added: 3, updated: 0, joined: 1, skipped: 1 }, 'another organization\'s student does not count as joined');
  assert.equal(await api.db.collection('placementRoster').countDocuments({ orgId: org._id }), 0, 'a check saves nothing');

  const applied = await api.call('POST', '/api/placement/import', { csv, apply: true }, rec);
  assert.equal(applied.body.applied, true);
  const again = await api.call('POST', '/api/placement/import', { csv: 'email,cgpa\nasha@college.test,9.1\n', apply: true }, rec);
  assert.deepEqual(again.body.summary, { rows: 1, added: 0, updated: 1, joined: 1, skipped: 0 });

  const dash = (await api.call('GET', '/api/placement/dashboard', undefined, rec)).body;
  assert.equal(dash.total, 3, 'roster rows (the outsider row is the roster\'s own) and joined students, by email');
  const a = dash.students.find((x) => x.email === 'asha@college.test');
  assert.deepEqual({ name: a.name, branch: a.branch, batch: a.batch, cgpa: a.cgpa, joined: a.joined, attempts: a.attempts, apt: a.sections.aptitude, avg: a.average, flags: a.flags },
    { name: 'Asha Rao', branch: 'CSE', batch: '2026', cgpa: 9.1, joined: true, attempts: 2, apt: 90, avg: 90, flags: 1 }, 'a blank cell keeps the name; best score per section; dismissed flags do not count');
  const out = dash.students.find((x) => x.email === 'outsider@else.test');
  assert.equal(out.joined, false, 'a student of no organization is not linked to this roster');
  assert.equal(out.attempts, 0);
  assert.deepEqual(dash.options.branches, ['CSE', 'ECE']);

  const ece = (await api.call('GET', '/api/placement/dashboard?branch=ECE', undefined, rec)).body;
  assert.deepEqual(ece.students.map((x) => x.email), ['ravi@college.test']);
  assert.equal(ece.departments.length, 1);
  const hi = (await api.call('GET', '/api/placement/dashboard?minCgpa=8.5&status=joined', undefined, rec)).body;
  assert.deepEqual(hi.students.map((x) => x.email), ['asha@college.test']);
  assert.equal(hi.overall.averageScore, 90);

  const other = await api.recruiter(await api.org());
  assert.equal((await api.call('GET', '/api/placement/dashboard', undefined, other)).body.total, 0, 'another institution sees none of it');
  assert.equal((await api.call('GET', '/api/placement/dashboard', undefined, asha)).status, 403, 'students cannot open it');
  assert.equal((await api.call('DELETE', `/api/placement/roster/${a.rosterId}`, undefined, other)).status, 404);
  assert.equal((await api.call('DELETE', `/api/placement/roster/${out.rosterId}`, undefined, rec)).status, 200);
  assert.equal((await api.call('GET', '/api/placement/dashboard', undefined, rec)).body.total, 2);

  const trail = (await api.call('GET', '/api/admin/audit?action=placement.import', undefined, rec)).body.events;
  assert.equal(trail.length, 2);
  assert.deepEqual(trail.map((e) => e.after.rows).sort(), [1, 3]);
});
