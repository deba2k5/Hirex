// Skill-gap reports: the pure summaries (no database) and the candidate and recruiter routes (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { cohortAverages, keyOpen, MIN_COHORT, studentReport } from '../lib/skillGap.js';

const topicMap = (rows) => new Map(rows.map(([key, section, topic, score, max, n, subs = []]) => [key, { section, topic, score, max, n, subs: new Map(subs) }]));

test('a scheduled exam counts only once its key is open', () => {
  const now = Date.now();
  assert.equal(keyOpen({ status: 'submitted' }, now), true);
  assert.equal(keyOpen({ status: 'in_progress' }, now), false);
  assert.equal(keyOpen({ status: 'submitted', scheduledExamId: 1, deadlineAt: new Date(now + 3600e3) }, now), false);
  assert.equal(keyOpen({ status: 'submitted', scheduledExamId: 1, deadlineAt: new Date(now - 3600e3) }, now), true);
});

test('cohort averages need enough students; the report ranks gaps against the cohort', () => {
  const totals = new Map();
  for (let i = 0; i < MIN_COHORT; i++) totals.set(`u${i}`, topicMap([['aptitude::ratios', 'aptitude', 'Ratios', 8, 10, 5], ['english::grammar', 'english', 'Grammar', 7, 10, 5]]));
  totals.set('u_small', topicMap([['coding1::graphs', 'coding1', 'Graphs', 5, 10, 5]]));
  const cohort = cohortAverages(totals, [...totals.keys()]);
  assert.equal(cohort.get('aptitude::ratios').pct, 80);
  assert.equal(cohort.get('coding1::graphs'), undefined, 'one student is not a cohort');

  const mine = topicMap([
    ['aptitude::ratios', 'aptitude', 'Ratios', 4, 10, 5, [['Mixtures', { score: 1, max: 4, n: 2 }], ['General', { score: 3, max: 6, n: 3 }]]],
    ['english::grammar', 'english', 'Grammar', 9, 10, 5],
    ['coding1::graphs', 'coding1', 'Graphs', 1, 2, 1],
  ]);
  const r = studentReport(mine, cohort, { cohortLabel: 'CSE students', sessions: 3 });
  assert.equal(r.gaps.length, 1, 'a topic with too few questions is not called a gap');
  assert.deepEqual({ topic: r.gaps[0].topic, pct: r.gaps[0].pct, delta: r.gaps[0].delta, practice: r.gaps[0].practice, focus: r.gaps[0].focus }, { topic: 'Ratios', pct: 40, delta: -40, practice: 'aptitude', focus: ['Mixtures'] });
  assert.deepEqual(r.strengths.map((s) => s.topic), ['Grammar']);
  assert.equal(r.topics.find((t) => t.topic === 'Graphs').cohortPct, null);
  assert.equal(r.topics.find((t) => t.topic === 'Grammar').level, 'strong');
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

test('students see their own gaps against classmates; recruiters see their institution only', dbTest, async () => {
  const company = await api.generalCompany();
  const org = await api.org();
  const rec = await api.recruiter(org);
  const q = (category, subtopic, points = 2) => ({ _id: new ObjectId(), companyId: company._id, round: 'aptitude', qtype: 'mcq', category, subtopic, prompt: 'x', points });
  const qs = [q('Ratios', 'Mixtures'), q('Ratios', 'Mixtures'), q('Ratios', 'Shares'), q('Time & Work', 'Pipes'), q('Time & Work', 'Pipes'), q('Time & Work', 'Pipes')];
  const scheduledQ = { _id: new ObjectId(), companyId: company._id, round: 'scheduled', qtype: 'mcq', category: 'Secret paper', points: 5, prompt: 'y' };
  await api.db.collection('questionBank').insertMany([...qs, scheduledQ]);

  async function student(i, ratioMarks, workMarks) {
    const u = await api.candidate({ orgId: org._id, email: `st${i}_${new ObjectId()}@college.test`, department: 'CSE' });
    const sid = new ObjectId();
    await api.db.collection('examSessions').insertOne({ _id: sid, userId: u._id, section: 'aptitude', status: 'submitted', startedAt: new Date(), endedAt: new Date() });
    const marks = [...ratioMarks, ...workMarks];
    await api.db.collection('examResponses').insertMany(qs.map((qq, j) => ({ sessionId: sid, questionId: qq._id, answer: 'a', score: marks[j] })));
    return { u, sid };
  }
  const me = await student(0, [0, 0, 2], [2, 2, 2]);
  const others = [];
  for (let i = 1; i <= 5; i++) others.push(await student(i, [2, 2, 2], [1, 1, 1]));
  // a reviewer override counts instead of the automatic mark
  await api.db.collection('examResponses').updateOne({ sessionId: me.sid, questionId: qs[2]._id }, { $set: { review: { score: 0 } } });
  // a scheduled exam whose key is still closed stays out
  const live = new ObjectId();
  await api.db.collection('examSessions').insertOne({ _id: live, userId: me.u._id, scheduledExamId: new ObjectId(), status: 'submitted', deadlineAt: new Date(Date.now() + 3600e3), startedAt: new Date(), endedAt: new Date() });
  await api.db.collection('examResponses').insertOne({ sessionId: live, questionId: scheduledQ._id, answer: 'b', score: 5 });

  const mine = await api.call('GET', '/api/skills/me', undefined, me.u);
  assert.equal(mine.status, 200);
  const r = mine.body.report;
  assert.equal(r.cohort, 'CSE students at your institution');
  assert.equal(r.sessions, 1, 'the scheduled exam is not counted yet');
  assert.equal(r.topics.find((t) => t.topic === 'Secret paper'), undefined);
  const ratios = r.topics.find((t) => t.topic === 'Ratios');
  assert.deepEqual({ pct: ratios.pct, cohort: ratios.cohortPct, delta: ratios.delta, level: ratios.level }, { pct: 0, cohort: 100, delta: -100, level: 'gap' });
  assert.equal(r.gaps[0].topic, 'Ratios');
  assert.deepEqual(r.gaps[0].focus.sort(), ['Mixtures', 'Shares']);
  assert.equal(r.strengths[0].topic, 'Time & Work');
  assert.equal((await api.call('GET', '/api/skills/me', undefined, rec)).status, 403, 'candidates only');

  // a student outside any institution gets their own scores but no comparison
  const solo = await api.candidate();
  const soloSid = new ObjectId();
  await api.db.collection('examSessions').insertOne({ _id: soloSid, userId: solo._id, section: 'aptitude', status: 'submitted', startedAt: new Date(), endedAt: new Date() });
  await api.db.collection('examResponses').insertOne({ sessionId: soloSid, questionId: qs[0]._id, answer: 'a', score: 2 });
  const soloR = (await api.call('GET', '/api/skills/me', undefined, solo)).body.report;
  assert.equal(soloR.cohort, null);
  assert.equal(soloR.topics[0].cohortPct, null);

  const view = await api.call('GET', `/api/placement/students/${me.u._id}/skill-gap`, undefined, rec);
  assert.equal(view.status, 200);
  assert.equal(view.body.report.gaps[0].topic, 'Ratios');
  assert.equal((await api.call('GET', `/api/placement/students/${me.u._id}/skill-gap`, undefined, await api.recruiter(await api.org()))).status, 404, 'another institution cannot open it');

  const cohort = (await api.call('GET', '/api/placement/skill-gaps', undefined, rec)).body;
  assert.equal(cohort.students, 6);
  assert.deepEqual(cohort.topics.map((t) => t.topic), ['Time & Work', 'Ratios'], 'weakest first');
  assert.equal(cohort.topics[0].departments.CSE.students, 6);
});
