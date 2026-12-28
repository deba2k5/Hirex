// Templates and the versioned question bank (#15), and setup readiness and the demo workspace (#25), through
// the real routes. Needs TEST_MONGODB_URI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';

let api;
let company;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi({ env: { ADMIN_EMAIL: 'owner@example.test', ADMIN_PASSWORD: 'owner-password-123', JWT_SECRET: 'x'.repeat(40) } });
  company = await api.generalCompany();
  await api.db.collection('questionBank').insertOne({ companyId: company._id, round: 'aptitude', qtype: 'mcq', prompt: 'seed', options: ['a', 'b'], correctAnswer: 'a', points: 1 });
});
after(async () => api?.close());

const DAY = 86_400_000;
const examBody = { title: 'Placement drive', examType: 'general', startAt: new Date(Date.now() + 2 * DAY).toISOString(), durationMin: 60, timezone: 'UTC', audience: { mode: 'all' }, reminder: { enabled: false }, announce: false,
  questions: [
    { type: 'mcq', prompt: 'Pick four', options: ['3', '4'], answer: '4', points: 2, section: 'Aptitude' },
    { type: 'descriptive', prompt: 'Explain hashing', answer: 'buckets, collisions', points: 5, section: 'Technical' },
  ] };
const prompts = async (examId) => (await api.db.collection('questionBank').find({ paperId: new ObjectId(examId) }).sort({ order: 1 }).toArray()).map((q) => q.prompt);

test('a template built from an exam previews, schedules copies, and later edits never reach scheduled exams', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const source = (await api.call('POST', '/api/admin/exams', examBody, rec)).body.exam.id;
  const created = await api.call('POST', '/api/admin/templates', { fromExamId: source, name: 'Campus drive v1' }, rec);
  assert.equal(created.status, 201);
  const id = created.body.template.id;

  const view = (await api.call('GET', `/api/admin/templates/${id}`, undefined, rec)).body;
  assert.equal(view.preview.questionCount, 2);
  assert.deepEqual(view.preview.byType, { mcq: 1, short: 0, descriptive: 1 });
  assert.equal(view.preview.totalPoints, 7);
  assert.deepEqual(view.preview.sections.map((s) => s.section), ['Aptitude', 'Technical']);
  assert.equal(view.preview.durationMin, 60);

  const first = await api.call('POST', `/api/admin/templates/${id}/schedule`, { startAt: new Date(Date.now() + 3 * DAY).toISOString(), title: 'Drive A' }, rec);
  assert.equal(first.status, 201);
  const examA = await api.db.collection('scheduledExams').findOne({ _id: new ObjectId(first.body.examId) });
  assert.equal(examA.status, 'draft', 'scheduling makes a draft to review and publish');
  assert.equal(examA.fromTemplate.version, 1);
  assert.deepEqual(await prompts(first.body.examId), ['Pick four', 'Explain hashing']);

  // a new version of a bank question: the scheduled exam keeps its own copy
  const key = view.questions[1].key;
  const edited = await api.call('PUT', `/api/admin/templates/questions/${key}`, { prompt: 'Explain hashing and collision handling' }, rec);
  assert.equal(edited.body.question.version, 2);
  assert.deepEqual(await prompts(first.body.examId), ['Pick four', 'Explain hashing'], 'the scheduled exam is unchanged');
  assert.deepEqual(await prompts(source), ['Pick four', 'Explain hashing'], 'and so is the exam the template came from');
  const versions = (await api.call('GET', `/api/admin/templates/questions/${key}/versions`, undefined, rec)).body.versions;
  assert.deepEqual(versions.map((v) => v.version), [2, 1]);

  const second = await api.call('POST', `/api/admin/templates/${id}/schedule`, { startAt: new Date(Date.now() + 4 * DAY).toISOString() }, rec);
  assert.deepEqual(await prompts(second.body.examId), ['Pick four', 'Explain hashing and collision handling'], 'new exams get the latest version');
  const examB = await api.db.collection('scheduledExams').findOne({ _id: new ObjectId(second.body.examId) });
  assert.equal(examB.fromTemplate.questions.find((q) => q.key === key).version, 2);
});

test('templates are renamed, reordered, cloned independently, archived and restored', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const id = (await api.call('POST', '/api/admin/templates', { name: 'Base', durationMin: 30, questions: examBody.questions }, rec)).body.template.id;
  const keys = (await api.call('GET', `/api/admin/templates/${id}`, undefined, rec)).body.questions.map((q) => q.key);

  const renamed = await api.call('PATCH', `/api/admin/templates/${id}`, { name: 'Base renamed', questionKeys: [keys[1], keys[0], 'not-a-key'] }, rec);
  assert.equal(renamed.body.template.name, 'Base renamed');
  assert.equal(renamed.body.template.version, 2);
  assert.deepEqual((await api.call('GET', `/api/admin/templates/${id}`, undefined, rec)).body.questions.map((q) => q.key), [keys[1], keys[0]], 'foreign keys are ignored');

  const clone = (await api.call('POST', `/api/admin/templates/${id}/clone`, {}, rec)).body.template;
  assert.equal(clone.name, 'Base renamed (copy)');
  const cloneKey = (await api.call('GET', `/api/admin/templates/${clone.id}`, undefined, rec)).body.questions[0].key;
  assert.notEqual(cloneKey, keys[1], 'the clone has its own questions');
  await api.call('PUT', `/api/admin/templates/questions/${cloneKey}`, { prompt: 'Changed only in the clone' }, rec);
  assert.equal((await api.call('GET', `/api/admin/templates/${id}`, undefined, rec)).body.questions[0].prompt, 'Explain hashing');

  assert.equal((await api.call('POST', `/api/admin/templates/${id}/archive`, {}, rec)).status, 200);
  assert.ok(!(await api.call('GET', '/api/admin/templates', undefined, rec)).body.templates.some((t) => t.id === id));
  assert.ok((await api.call('GET', '/api/admin/templates?status=archived', undefined, rec)).body.templates.some((t) => t.id === id));
  assert.equal((await api.call('POST', `/api/admin/templates/${id}/schedule`, { startAt: new Date().toISOString() }, rec)).status, 409);
  assert.equal((await api.call('POST', `/api/admin/templates/${id}/restore`, {}, rec)).status, 200);
});

test('templates and bank questions are scoped to the organization', dbTest, async () => {
  const a = await api.recruiter(await api.org());
  const b = await api.recruiter(await api.org());
  const source = (await api.call('POST', '/api/admin/exams', examBody, a)).body.exam.id;
  const id = (await api.call('POST', '/api/admin/templates', { fromExamId: source, name: 'Private' }, a)).body.template.id;
  const key = (await api.call('GET', `/api/admin/templates/${id}`, undefined, a)).body.questions[0].key;
  assert.equal((await api.call('GET', `/api/admin/templates/${id}`, undefined, b)).status, 404);
  assert.equal((await api.call('POST', `/api/admin/templates/${id}/schedule`, { startAt: new Date().toISOString() }, b)).status, 404);
  assert.equal((await api.call('POST', `/api/admin/templates/${id}/clone`, {}, b)).status, 404);
  assert.equal((await api.call('PUT', `/api/admin/templates/questions/${key}`, { prompt: 'hijacked' }, b)).status, 404);
  assert.equal((await api.call('POST', '/api/admin/templates', { fromExamId: source, name: 'Stolen' }, b)).status, 404);
  assert.equal((await api.call('GET', '/api/admin/templates', undefined, b)).body.templates.length, 0);
});

test('setup readiness is for the platform admin and never shows secret values', dbTest, async () => {
  const r = await api.call('GET', '/api/admin/setup', undefined, api.platformAdmin);
  assert.equal(r.status, 200);
  const byId = Object.fromEntries(r.body.checks.map((c) => [c.id, c]));
  assert.equal(byId.database.ok, true);
  assert.equal(byId.jwt.ok, true);
  assert.equal(byId.seed.ok, true);
  assert.equal(byId.app_url.ok, false);
  assert.equal(r.body.ready, false, 'a required item is missing');
  const text = JSON.stringify(r.body);
  for (const value of [process.env.JWT_SECRET, process.env.ADMIN_PASSWORD, process.env.MONGODB_URI]) assert.equal(text.includes(value), false);
  assert.equal((await api.call('GET', '/api/admin/setup', undefined, await api.recruiter(await api.org()))).status, 403);
});

test('the demo workspace is fake, separate from real data, safe to reset, and never emailed', dbTest, async () => {
  const org = await api.org();
  const rec = await api.recruiter(org);
  const real = await api.candidate({ orgId: org._id, displayName: 'Real Student' });
  const outside = await api.candidate({ displayName: 'Independent Student' });

  const opened = await api.call('POST', '/api/admin/setup/demo', {}, rec);
  assert.equal(opened.status, 200);
  const demo = opened.body.token;
  const overview = (await api.call('GET', '/api/admin/overview', undefined, demo)).body;
  assert.equal(overview.candidates.length, 8);
  assert.ok(overview.candidates.every((c) => c.email.endsWith('@demo.hirex.invalid')));
  const exams = (await api.call('GET', '/api/admin/exams', undefined, demo)).body.exams;
  assert.equal(exams.length, 2);
  const finished = exams.find((e) => /finished/.test(e.title));
  const detail = (await api.call('GET', `/api/admin/exams/${finished.id}`, undefined, demo)).body;
  assert.equal(detail.roster.filter((r) => r.status === 'submitted').length, 6, 'a sample results view without real data');
  assert.equal((await api.call('POST', '/api/admin/setup/demo', {}, rec)).body.orgId, opened.body.orgId, 'opening again returns the same workspace');

  // real views never show demo data
  const realView = (await api.call('GET', '/api/admin/overview', undefined, rec)).body.candidates.map((c) => c.id);
  assert.deepEqual(realView, [String(real._id)]);
  const platform = (await api.call('GET', '/api/admin/overview', undefined, api.platformAdmin)).body;
  assert.ok(!platform.candidates.some((c) => c.email.endsWith('@demo.hirex.invalid')));
  assert.ok(platform.candidates.some((c) => c.id === String(outside._id)));
  assert.ok(!(await api.call('GET', '/api/admin/exams', undefined, api.platformAdmin)).body.exams.some((e) => e.id === finished.id));

  // demo candidates are never emailed, even on "Email now"
  const upcoming = exams.find((e) => /upcoming/.test(e.title));
  await api.call('POST', `/api/admin/exams/${upcoming.id}/send`, { kind: 'reminder', recipients: 'all' }, demo);
  assert.equal(await api.db.collection('mailOutbox').countDocuments({ to: /demo\.hirex\.invalid$/ }), 0);

  // reset throws away only the demo workspace
  await api.call('POST', '/api/admin/exams', { ...examBody, title: 'Made inside the demo' }, demo);
  const reset = await api.call('POST', '/api/admin/setup/demo/reset', {}, demo);
  assert.equal(reset.status, 200);
  assert.notEqual(reset.body.orgId, opened.body.orgId);
  assert.equal(await api.db.collection('organizations').countDocuments({ _id: new ObjectId(opened.body.orgId) }), 0);
  assert.equal(await api.db.collection('scheduledExams').countDocuments({ title: 'Made inside the demo' }), 0);
  for (const u of [real, outside, rec]) assert.ok(await api.db.collection('users').findOne({ _id: u._id }), 'real accounts are untouched');
  assert.ok(await api.db.collection('organizations').findOne({ _id: org._id }));
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, demo)).status, 401, 'the old demo session ends with its workspace');
  assert.equal((await api.call('GET', '/api/admin/overview', undefined, reset.body.token)).body.candidates.length, 8);
});
