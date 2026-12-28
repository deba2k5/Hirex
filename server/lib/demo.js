// A disposable demo workspace with clearly fake data, one per requesting institution (or the platform).
// Every demo record carries demo: true and belongs to a demo organization, so resetting can only ever touch
// demo data, and platform-wide views leave it out. Demo addresses end in .invalid and are never emailed.
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { deleteCandidateData } from './deletion.js';

export const DEMO_DOMAIN = 'demo.hirex.invalid';
const DAY = 86_400_000;
const NAMES = ['Aarav Sample', 'Diya Example', 'Kabir Placeholder', 'Meera Testcase', 'Rohan Demo', 'Sara Sampleton', 'Vikram Mockwell', 'Zoya Fakhri'];
const DEPTS = ['CSE', 'ECE', 'IT', 'ME'];
const QUESTIONS = [
  { answerType: 'mcq', qtype: 'mcq', prompt: 'Which data structure gives O(1) average lookup by key?', options: ['Linked list', 'Hash table', 'Binary heap', 'Stack'], correctAnswer: 'Hash table', points: 2, category: 'Data structures' },
  { answerType: 'short', qtype: 'behavioral', prompt: 'What is the time complexity of binary search?', options: null, correctAnswer: 'O(log n)', points: 2, category: 'Algorithms' },
  { answerType: 'descriptive', qtype: 'behavioral', prompt: 'Explain the difference between a process and a thread.', options: null, correctAnswer: 'Processes have separate memory; threads share memory within a process; context switching cost; communication.', points: 6, category: 'Operating systems' },
];
const isDemoEmail = (email) => String(email ?? '').toLowerCase().endsWith(`@${DEMO_DOMAIN}`);
export const notDemoRecipient = (r) => !isDemoEmail(r?.email);

/** Builds the demo workspace for `demoFor` (an organization id, or null for the platform admin). */
export async function createDemo(db, demoFor, { now = new Date() } = {}) {
  const general = await db.collection('companies').findOne({ slug: 'general', isActive: true });
  if (!general) throw Object.assign(new Error('Seed the database first (npm run seed): the demo needs the general assessment company.'), { status: 503 });
  const orgId = new ObjectId();
  const tag = String(orgId).slice(-6);
  await db.collection('organizations').insertOne({
    _id: orgId, name: 'Demo College (sample data)', demo: true, demoFor: demoFor ? new ObjectId(String(demoFor)) : null, plan: 'ent_year',
    seats: { recruiters: 2, students: 50 }, validUntil: new Date(now.getTime() + 365 * DAY), joinCode: `DEMO${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    contact: null, createdAt: now, updatedAt: now,
  });
  const recruiter = { _id: new ObjectId(), email: `demo-recruiter.${tag}@${DEMO_DOMAIN}`, passwordHash: null, displayName: 'Demo recruiter', role: 'recruiter', orgId, demo: true, createdAt: now, updatedAt: now };
  const students = NAMES.map((name, i) => ({
    _id: new ObjectId(), email: `${name.split(' ')[0].toLowerCase()}.${tag}@${DEMO_DOMAIN}`, passwordHash: null, displayName: name, role: 'candidate', orgId, demo: true,
    year: String((i % 4) + 1), department: DEPTS[i % DEPTS.length], enrollmentNo: `DEMO-${100 + i}`, faceEnrolled: false, enrollmentStatus: 'pending', emailVerified: true, createdAt: now, updatedAt: now,
  }));
  await db.collection('users').insertMany([recruiter, ...students]);

  async function exam(title, startAt, durationMin, status) {
    const _id = new ObjectId();
    const qs = QUESTIONS.map((q, i) => ({ ...q, _id: new ObjectId(), paperId: _id, companyId: general._id, round: 'scheduled', order: i, answerSource: 'paper', subtopic: 'Sample', demo: true, createdAt: now }));
    await db.collection('questionBank').insertMany(qs);
    const doc = {
      _id, title, examType: 'general', startAt, durationMin, timezone: 'UTC', notes: 'Sample exam with fake candidates.', shuffle: false, lateEntryMin: 0,
      audience: { mode: 'all', userIds: [] }, reminder: { enabled: false, minutesBefore: 30, recipients: 'assigned', userIds: [], extraEmails: [] }, announce: false,
      questionIds: qs.map((q) => q._id), questionCount: qs.length, totalPoints: qs.reduce((s, q) => s + q.points, 0), source: { fileName: 'demo', chars: null, engine: 'demo' },
      status, scheduleVersion: 1, mail: {}, portalUrl: null, orgId, demo: true, createdBy: recruiter._id, createdAt: now, updatedAt: now, publishedAt: status === 'published' ? now : null,
    };
    await db.collection('scheduledExams').insertOne(doc);
    return { doc, qs };
  }
  const past = await exam('Sample placement test (finished)', new Date(now.getTime() - 2 * DAY), 60, 'published');
  await exam('Sample mock drive (upcoming)', new Date(now.getTime() + 3 * DAY), 45, 'published');

  // six finished attempts with a spread of scores, one in-progress-then-abandoned, one never started
  const scores = [[2, 2, 5], [2, 2, 3], [0, 2, 4], [2, 0, 2], [2, 2, 6], [0, 0, 1]];
  for (let i = 0; i < 7; i++) {
    const s = students[i];
    const sessionId = new ObjectId();
    const done = i < 6;
    const marks = scores[i] ?? [0, 0, 0];
    const score = marks.reduce((a, b) => a + b, 0);
    const startedAt = new Date(past.doc.startAt.getTime() + 2 * 60_000);
    await db.collection('examSessions').insertOne({
      _id: sessionId, userId: s._id, scheduledExamId: past.doc._id, companyId: general._id, section: 'scheduled', currentRound: null, examTitle: past.doc.title,
      status: done ? 'submitted' : 'abandoned', questionIds: past.doc.questionIds, questionRound: 'scheduled', deadlineAt: new Date(past.doc.startAt.getTime() + 60 * 60_000),
      startedAt, endedAt: new Date(startedAt.getTime() + (35 + i * 3) * 60_000), faceGatePassedAt: startedAt, integrityScore: i === 3 ? 60 : 100, demo: true, createdAt: startedAt,
      ...(done ? { scheduledScore: score, scheduledMax: 10, scheduledPct: score * 10, overallPct: score * 10 } : {}),
    });
    if (done) {
      await db.collection('examResponses').insertMany(past.qs.map((q, k) => ({
        sessionId, questionId: q._id, round: 'scheduled', answer: k === 0 ? (marks[0] ? 'Hash table' : 'Stack') : k === 1 ? (marks[1] ? 'O(log n)' : 'O(n)') : 'A sample answer written for the demo.', score: marks[k], graded: true, demo: true, createdAt: startedAt,
      })));
    }
    if (i === 3) await db.collection('violations').insertOne({ sessionId, userId: s._id, type: 'TAB_HIDDEN', severity: 'warning', message: 'Sample flag: the tab was hidden.', snapshotFileId: null, demo: true, createdAt: startedAt });
  }
  return { orgId, recruiter };
}

/** Removes the demo workspace of `demoFor`. Every filter is pinned to a demo organization and demo: true. */
export async function resetDemo(db, demoFor, buckets) {
  const orgs = await db.collection('organizations').find({ demo: true, demoFor: demoFor ? new ObjectId(String(demoFor)) : null }).project({ _id: 1 }).toArray();
  let removed = 0;
  for (const { _id: orgId } of orgs) {
    const users = await db.collection('users').find({ orgId, demo: true }).toArray();
    for (const u of users.filter((x) => x.role === 'candidate')) await deleteCandidateData(db, u, buckets);
    // the sample exams, and anything a visitor created inside the demo workspace (orgId is a demo organization)
    const exams = await db.collection('scheduledExams').find({ orgId }).project({ _id: 1 }).toArray();
    await db.collection('questionBank').deleteMany({ paperId: { $in: exams.map((e) => e._id) } });
    await db.collection('scheduledExams').deleteMany({ orgId });
    await db.collection('users').deleteMany({ orgId, demo: true });
    await db.collection('organizations').deleteOne({ _id: orgId, demo: true });
    removed++;
  }
  return removed;
}

export const findDemo = (db, demoFor) => db.collection('organizations').findOne({ demo: true, demoFor: demoFor ? new ObjectId(String(demoFor)) : null });
