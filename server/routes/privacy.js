// A candidate's own data controls:
//   GET  /api/privacy/notices         the current plain-language notices (public)
//   GET  /api/privacy/consent         my latest choice per notice
//   POST /api/privacy/consent         accept or decline one notice version
//   GET  /api/privacy/export          everything Hirex holds about me, as JSON
//   GET  /api/privacy/files/:bucket/:id   one of my recordings or snapshots
//   POST /api/privacy/delete          delete my account (password required), with a report of what was kept and why
import express from 'express';
import { ObjectId } from 'mongodb';
import { exportPdf } from '../lib/exportPdf.js';
import { getDb, getRecordingBucket, getSnapshotBucket } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { NOTICES, NOTICE_KEYS, consentState, recordConsent } from '../lib/consent.js';
import { verifyPassword } from '../lib/passwords.js';
import { deleteCandidateData } from '../lib/deletion.js';
import { recordAudit } from '../lib/audit.js';

export const privacy = express.Router();

privacy.get('/notices', (_req, res) => {
  res.json({ notices: Object.fromEntries(NOTICE_KEYS.map((k) => [k, NOTICES[k]])) });
});

const me = express.Router();
me.use(requireAuth, requireRole('candidate'));

me.get('/consent', asyncHandler(async (req, res) => {
  const db = await getDb();
  res.json({ notices: Object.fromEntries(NOTICE_KEYS.map((k) => [k, NOTICES[k]])), consent: await consentState(db, req.userId) });
}));

me.post('/consent', asyncHandler(async (req, res) => {
  const { notice, version, choice } = req.body ?? {};
  if (!NOTICE_KEYS.includes(notice)) return res.status(400).json({ error: 'invalid_input', detail: 'Unknown notice.' });
  if (!['accepted', 'declined'].includes(choice)) return res.status(400).json({ error: 'invalid_input', detail: 'choice must be "accepted" or "declined".' });
  // a choice only counts for the text the candidate actually saw
  if (version !== NOTICES[notice].version) return res.status(409).json({ error: 'notice_changed', detail: 'This notice has been updated. Please read the new version.', version: NOTICES[notice].version });
  const db = await getDb();
  const doc = await recordConsent(db, req.userId, notice, version, choice);
  res.status(201).json({ notice, version, choice, at: doc.at });
}));

const strip = (doc, drop = []) => {
  if (!doc) return doc;
  const out = { ...doc };
  for (const k of drop) delete out[k];
  return out;
};

/** Everything stored about one candidate, as the export returns it. Null when the account is gone. */
async function exportBundle(db, userId) {
  const user = await db.collection('users').findOne({ _id: userId });
  if (!user) return null;
  const sessions = await db.collection('examSessions').find({ userId }).toArray();
  const sessionIds = sessions.map((s) => s._id);
  const bySession = (name, projection) => db.collection(name).find({ sessionId: { $in: sessionIds } }, projection ? { projection } : {}).toArray();
  const [responses, codeSubmissions, codeReplays, assistantChats, cvs, violations, voice, speaking, faceGate, reviewRequests, assistive, payments, consent, face, recordingFiles] = await Promise.all([
    bySession('examResponses'),
    bySession('codeSubmissions'),
    bySession('codeReplays'),
    bySession('codeAssist'),
    bySession('candidateCvs'),
    bySession('violations'),
    bySession('voiceInterviewResponses'),
    bySession('speakingRecordings'),
    bySession('faceGateAttempts'),
    db.collection('reviewRequests').find({ userId }).toArray(),
    bySession('assistiveEvents'),
    db.collection('payments').find({ userId }).project({ pendingOrg: 0 }).toArray(),
    db.collection('consentRecords').find({ userId }).sort({ at: 1 }).toArray(),
    db.collection('faceEmbeddings').findOne({ userId }, { projection: { createdAt: 1, model: 1, embedding: 1 } }),
    sessionIds.length ? db.collection('recordings.files').find({ 'metadata.sessionId': { $in: sessionIds } }).project({ filename: 1, length: 1, uploadDate: 1, contentType: 1 }).toArray() : [],
  ]);
  const snapshotIds = violations.map((v) => v.snapshotFileId).filter(Boolean);
  const snapshotFiles = snapshotIds.length ? await db.collection('snapshots.files').find({ _id: { $in: snapshotIds } }).project({ length: 1, uploadDate: 1 }).toArray() : [];
  const exportedAt = new Date();
  return {
    exportedAt,
    about: 'Everything Hirex stores about your account. Recordings and snapshots are listed with a download path; open it while signed in.',
    account: strip(user, ['passwordHash', 'appliedOrders']),
    consent,
    face: face ? { stored: true, model: face.model ?? null, createdAt: face.createdAt ?? null, description: 'A numeric description of your face (128 numbers), not a photo.', embedding: face.embedding } : { stored: false },
    sessions,
    answers: responses,
    codeSubmissions,
    codeEditHistory: codeReplays,
    assistantChats,
    cvs,
    proctoringFlags: violations,
    assistiveTechnologyEvents: assistive,
    voiceAnswers: voice,
    speakingAnswers: speaking,
    faceChecks: faceGate,
    reviewRequests,
    payments,
    files: {
      recordings: recordingFiles.map((f) => ({ id: String(f._id), name: f.filename, bytes: f.length, uploadedAt: f.uploadDate, contentType: f.contentType ?? null, download: `/api/privacy/files/recordings/${f._id}` })),
      snapshots: snapshotFiles.map((f) => ({ id: String(f._id), bytes: f.length, uploadedAt: f.uploadDate, download: `/api/privacy/files/snapshots/${f._id}` })),
    },
  };
}

me.get('/export', asyncHandler(async (req, res) => {
  const bundle = await exportBundle(await getDb(), new ObjectId(req.userId));
  if (!bundle) return res.status(404).json({ error: 'not_found' });
  res.set({
    'Content-Disposition': `attachment; filename="hirex-my-data-${bundle.exportedAt.toISOString().slice(0, 10)}.json"`,
    'Cache-Control': 'no-store',
  });
  res.json(bundle);
}));

// The same data as a readable PDF. The JSON stays the complete, machine-readable copy.
me.get('/export.pdf', asyncHandler(async (req, res) => {
  const db = await getDb();
  const bundle = await exportBundle(db, new ObjectId(req.userId));
  if (!bundle) return res.status(404).json({ error: 'not_found' });
  const questionIds = [...new Set([...bundle.answers, ...bundle.codeSubmissions, ...bundle.voiceAnswers].map((r) => r.questionId).filter(Boolean).map(String))];
  const questions = questionIds.length
    ? await db.collection('questionBank').find({ _id: { $in: questionIds.map((id) => new ObjectId(id)) } }).project({ prompt: 1, round: 1, category: 1 }).toArray()
    : [];
  const pdf = await exportPdf(bundle, { questions: new Map(questions.map((q) => [String(q._id), q])) });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="hirex-my-data-${bundle.exportedAt.toISOString().slice(0, 10)}.pdf"`,
    'Content-Length': String(pdf.length),
    'Cache-Control': 'no-store',
  });
  res.end(pdf);
}));

me.get('/files/:bucket/:id', asyncHandler(async (req, res) => {
  const { bucket } = req.params;
  if (!['recordings', 'snapshots'].includes(bucket) || !/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'invalid_input' });
  const id = new ObjectId(req.params.id);
  const db = await getDb();
  const userId = new ObjectId(req.userId);
  // the file must belong to one of my own sessions
  const owned = bucket === 'recordings'
    ? await (async () => {
        const f = await db.collection('recordings.files').findOne({ _id: id }, { projection: { 'metadata.sessionId': 1 } });
        return f?.metadata?.sessionId && await db.collection('examSessions').findOne({ _id: f.metadata.sessionId, userId }, { projection: { _id: 1 } });
      })()
    : await db.collection('violations').findOne({ snapshotFileId: id, userId }, { projection: { _id: 1 } });
  if (!owned) return res.status(404).json({ error: 'not_found' });
  const store = bucket === 'recordings' ? await getRecordingBucket() : await getSnapshotBucket();
  const file = await db.collection(`${bucket}.files`).findOne({ _id: id });
  res.set({ 'Content-Type': file?.contentType ?? (bucket === 'snapshots' ? 'image/jpeg' : 'application/octet-stream'), 'Cache-Control': 'no-store' });
  store.openDownloadStream(id).on('error', () => { if (!res.headersSent) res.status(404).end(); else res.end(); }).pipe(res);
}));

me.post('/delete', asyncHandler(async (req, res) => {
  const password = req.body?.password;
  if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'invalid_input', detail: 'Enter your password to confirm.' });
  const db = await getDb();
  const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId), role: 'candidate' });
  if (!user) return res.status(404).json({ error: 'not_found' });
  if (!(await verifyPassword(password, user.passwordHash)).ok) return res.status(401).json({ error: 'invalid_credentials', detail: 'That password is not right.' });
  const paidKept = await db.collection('payments').countDocuments({ userId: user._id, status: 'paid' });
  const sessionsDeleted = await deleteCandidateData(db, user, { snapshots: await getSnapshotBucket(), recordings: await getRecordingBucket() });
  await recordAudit(db, { userId: null, role: 'candidate' }, { action: 'candidate.self_delete', orgId: user.orgId ?? null, target: { type: 'candidate', id: user._id }, after: { sessionsDeleted } });
  res.json({
    deleted: true,
    completedAt: new Date(),
    removed: ['account and profile', 'face description', `${sessionsDeleted} exam attempt${sessionsDeleted === 1 ? '' : 's'} with answers, code, assistant chats, CVs, proctoring flags and snapshots`, 'recordings', 'review requests', 'consent records', 'queued emails'],
    retained: [
      ...(paidKept ? [{ record: `${paidKept} paid payment record${paidKept === 1 ? '' : 's'}`, reason: 'Kept for accounting and tax records. They hold the plan, amount, date and payment reference.' }] : []),
      { record: 'Audit trail entries', reason: 'Your institution\'s record of actions keeps an entry that an account was deleted. It names the account by id only, with no personal details.' },
      { record: 'Backups', reason: 'Copies in encrypted backups expire on the backup schedule and are not restored for deleted accounts.' },
    ],
  });
}));

privacy.use('/', me);
