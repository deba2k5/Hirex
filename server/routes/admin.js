import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb, getRecordingBucket, getSnapshotBucket } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { deleteCandidateData, deleteSessionData } from '../lib/deletion.js';
import { GATE_REVIEW } from '../lib/faceGate.js';
import { DECISIONS, cleanNote, countingFlags, flagDto } from '../lib/flags.js';
import { instanceSnapshot } from '../lib/metrics.js';
import { platformOnly, recruiterScope, studentScope } from '../lib/orgs.js';
import { recordAudit } from '../lib/audit.js';

const router = express.Router();
// every console route: a recruiter, and for an institution's recruiter an active licence
router.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

function parseObjectId(value) {
  return ObjectId.isValid(value) ? new ObjectId(value) : null;
}

const buckets = async () => ({ snapshots: await getSnapshotBucket(), recordings: await getRecordingBucket() });

router.get('/overview', asyncHandler(async (req, res) => {
  const db = await getDb();
  // an institution's recruiter sees only that institution's students and their sessions
  const scope = studentScope(req);
  const scopedIds = req.orgId ? (await db.collection('users').find({ role: 'candidate', ...scope }).project({ _id: 1 }).toArray()).map((u) => u._id) : null;
  // the platform view leaves the demo workspace out
  const sessionFilter = scopedIds ? { userId: { $in: scopedIds } } : { demo: { $ne: true } };
  const [users, sessions] = await Promise.all([
    db.collection('users').find({ role: 'candidate', ...scope }).project({
      passwordHash: 0,
      faceEmbedding: 0,
    }).sort({ createdAt: -1 }).toArray(),
    db.collection('examSessions').find(sessionFilter).project({
      userId: 1,
      section: 1,
      status: 1,
      startedAt: 1,
      endedAt: 1,
      createdAt: 1,
      overallPct: 1,
      englishPct: 1,
      aptitudePct: 1,
      aiTechnicalPct: 1,
      coding1Pct: 1,
      coding2Pct: 1,
      technical_interviewPct: 1,
      integrityScore: 1,
      examTitle: 1,
    }).sort({ createdAt: -1 }).toArray(),
  ]);
  const violations = await db.collection('violations').find(countingFlags(scopedIds ? { sessionId: { $in: sessions.map((x) => x._id) } } : { demo: { $ne: true } })).project({ sessionId: 1 }).toArray();

  const violationsBySession = new Map();
  for (const violation of violations) {
    const key = String(violation.sessionId);
    violationsBySession.set(key, (violationsBySession.get(key) ?? 0) + 1);
  }
  const sessionsByUser = new Map();
  for (const session of sessions) {
    const key = String(session.userId);
    const list = sessionsByUser.get(key) ?? [];
    list.push({
      id: String(session._id),
      section: session.section ?? 'assessment',
      title: session.examTitle ?? null,
      status: session.status,
      startedAt: session.startedAt ?? session.createdAt ?? null,
      endedAt: session.endedAt ?? null,
      percentage: session.section === 'english' ? session.englishPct
        : session.section === 'aptitude' ? session.aptitudePct
          : session.section === 'ai_technical' ? session.aiTechnicalPct
            : session.section === 'coding1' ? session.coding1Pct
              : session.section === 'coding2' ? session.coding2Pct
                : session.section === 'technical_interview' ? session.technical_interviewPct
                  : session.overallPct ?? null,
      integrityScore: session.integrityScore ?? null,
      violations: violationsBySession.get(String(session._id)) ?? 0,
    });
    sessionsByUser.set(key, list);
  }

  const candidates = users.map((user) => {
    const candidateSessions = sessionsByUser.get(String(user._id)) ?? [];
    const completed = candidateSessions.filter((session) => ['submitted', 'auto_submitted'].includes(session.status));
    const percentages = completed.map((session) => session.percentage).filter((value) => typeof value === 'number');
    return {
      id: String(user._id),
      name: user.displayName ?? '',
      email: user.email ?? '',
      year: user.year ?? '',
      department: user.department ?? '',
      enrollmentNo: user.enrollmentNo ?? '',
      enrollmentStatus: user.enrollmentStatus ?? 'pending',
      createdAt: user.createdAt ?? null,
      lastUpdatedAt: user.updatedAt ?? null,
      lastSeenAt: user.lastSeenAt ?? null,
      currentPage: user.currentPage ?? null,
      sessions: candidateSessions,
      completedAssessments: completed.length,
      averagePercentage: percentages.length ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length) : null,
    };
  });

  const completedSessions = sessions.filter((session) => ['submitted', 'auto_submitted'].includes(session.status));
  const scored = completedSessions.map((session) => session.section === 'english' ? session.englishPct
    : session.section === 'aptitude' ? session.aptitudePct
      : session.section === 'ai_technical' ? session.aiTechnicalPct
        : session.section === 'coding1' ? session.coding1Pct
          : session.section === 'coding2' ? session.coding2Pct
            : session.section === 'technical_interview' ? session.technical_interviewPct
              : session.overallPct).filter((value) => typeof value === 'number');
  res.json({
    generatedAt: new Date().toISOString(),
    analytics: {
      registeredCandidates: candidates.length,
      completedAssessments: completedSessions.length,
      activeAssessments: sessions.filter((session) => ['pending_manual_review', 'in_progress'].includes(session.status)).length,
      averageScore: scored.length ? Math.round(scored.reduce((sum, value) => sum + value, 0) / scored.length) : 0,
      flaggedAssessments: violationsBySession.size,
      // candidates whose app pinged within the last 90 seconds
      liveCandidates: candidates.filter((c) => c.lastSeenAt && Date.now() - new Date(c.lastSeenAt).getTime() < 90_000).length,
    },
    candidates,
  });
}));

router.delete('/candidates/:id', asyncHandler(async (req, res) => {
  const userId = parseObjectId(req.params.id);
  if (!userId) return res.status(400).json({ error: 'invalid_candidate' });
  const db = await getDb();
  const candidate = await db.collection('users').findOne({ _id: userId, role: 'candidate', ...studentScope(req) });
  if (!candidate) return res.status(404).json({ error: 'candidate_not_found' });
  const sessionsDeleted = await deleteCandidateData(db, candidate, await buckets());
  // the event names the account by id only: the candidate's details are gone with it
  await recordAudit(db, req, { action: 'candidate.delete', orgId: candidate.orgId, target: { type: 'candidate', id: userId }, after: { sessionsDeleted } });
  res.json({ deleted: true, candidateId: String(userId), sessionsDeleted });
}));

// Clears a candidate's enrolled face so they can enroll again. Candidates cannot replace it themselves.
router.delete('/candidates/:id/face', asyncHandler(async (req, res) => {
  const userId = parseObjectId(req.params.id);
  if (!userId) return res.status(400).json({ error: 'invalid_candidate' });
  const db = await getDb();
  const candidate = await db.collection('users').findOne({ _id: userId, role: 'candidate', ...studentScope(req) }, { projection: { _id: 1, orgId: 1, email: 1 } });
  if (!candidate) return res.status(404).json({ error: 'candidate_not_found' });
  await db.collection('faceEmbeddings').deleteMany({ userId });
  await db.collection('users').updateOne({ _id: userId }, { $set: { faceEnrolled: false, enrollmentStatus: 'pending', updatedAt: new Date() } });
  await recordAudit(db, req, { action: 'candidate.face_reset', orgId: candidate.orgId, target: { type: 'candidate', id: userId, label: candidate.email } });
  res.json({ ok: true });
}));

// Confirms or dismisses one integrity flag, with an optional note. A dismissed flag stops counting.
router.post('/flags/:id/review', asyncHandler(async (req, res) => {
  const flagId = parseObjectId(req.params.id);
  if (!flagId) return res.status(400).json({ error: 'invalid_flag' });
  const decision = req.body?.decision;
  if (!DECISIONS.includes(decision)) return res.status(400).json({ error: 'invalid_input', detail: 'decision must be "confirmed" or "dismissed".' });
  const note = cleanNote(req.body?.note, { required: decision === 'dismissed' });
  if (note === null) return res.status(400).json({ error: 'invalid_input', detail: 'Say why the flag is dismissed (up to 1000 characters).' });
  const db = await getDb();
  const flag = await db.collection('violations').findOne({ _id: flagId });
  const candidate = flag && await db.collection('users').findOne({ _id: flag.userId, role: 'candidate', ...studentScope(req) }, { projection: { _id: 1, email: 1 } });
  if (!candidate) return res.status(404).json({ error: 'flag_not_found' });
  const review = { status: decision, note, by: req.userId, at: new Date() };
  await db.collection('violations').updateOne({ _id: flagId }, { $set: { review } });
  await recordAudit(db, req, {
    action: `flag.${decision}`,
    target: { type: 'flag', id: flagId, label: `${flag.type} · ${candidate.email}` },
    before: flag.review ? { status: flag.review.status } : null,
    after: { status: decision },
    note: note || undefined,
  });
  res.json({ flag: flagDto({ ...flag, review }) });
}));

// Opens an exam held at the face gate, once the recruiter has confirmed who the candidate is.
router.post('/sessions/:id/face-approve', asyncHandler(async (req, res) => {
  const sessionId = parseObjectId(req.params.id);
  if (!sessionId) return res.status(400).json({ error: 'invalid_session' });
  const db = await getDb();
  const session = await db.collection('examSessions').findOne({ _id: sessionId });
  const candidate = session && await db.collection('users').findOne({ _id: session.userId, role: 'candidate', ...studentScope(req) }, { projection: { _id: 1, orgId: 1, email: 1 } });
  if (!candidate) return res.status(404).json({ error: 'session_not_found' });
  const now = new Date();
  const r = await db.collection('examSessions').updateOne(
    { _id: sessionId, status: GATE_REVIEW },
    { $set: { status: 'in_progress', currentRound: session.currentRound ?? 'technical', faceGatePassedAt: now, faceGateApprovedBy: req.userId, startedAt: now } },
  );
  if (!r.matchedCount) return res.status(409).json({ error: 'not_awaiting_review', detail: 'This session is not waiting for a face review.' });
  await recordAudit(db, req, { action: 'session.face_approve', orgId: candidate.orgId, target: { type: 'session', id: sessionId, label: `${candidate.email ?? ''} · ${session.examTitle ?? session.section ?? ''}` } });
  res.json({ ok: true, status: 'in_progress' });
}));

router.delete('/sessions/:id', asyncHandler(async (req, res) => {
  const sessionId = parseObjectId(req.params.id);
  if (!sessionId) return res.status(400).json({ error: 'invalid_session' });
  const db = await getDb();
  const session = await db.collection('examSessions').findOne({ _id: sessionId });
  if (!session) return res.status(404).json({ error: 'report_not_found' });
  const candidate = await db.collection('users').findOne({ _id: session.userId, role: 'candidate', ...studentScope(req) }, { projection: { _id: 1, orgId: 1, email: 1 } });
  if (!candidate) return res.status(404).json({ error: 'candidate_not_found' });
  await deleteSessionData(db, session, await buckets());
  await recordAudit(db, req, { action: 'session.delete', orgId: candidate.orgId, target: { type: 'session', id: sessionId, label: `${candidate.email ?? ''} · ${session.examTitle ?? session.section ?? ''}` } });
  res.json({ deleted: true, sessionId: String(sessionId) });
}));

/* ----------------------------------------------------------------- system health (for the console's monitoring panel) */

// Cluster-wide numbers come from Prometheus when PROMETHEUS_URL is set (docker compose stack);
// otherwise this instance's own counters are summarised (e.g. on Vercel).
const PROM_QUERIES = {
  rps: 'sum(rate(hirex_http_request_duration_seconds_count[2m]))',
  errorRatePct: '100 * sum(rate(hirex_http_request_duration_seconds_count{status_code=~"5.."}[5m])) / clamp_min(sum(rate(hirex_http_request_duration_seconds_count[5m])), 1e-9)',
  p95Seconds: 'histogram_quantile(0.95, sum by (le) (rate(hirex_http_request_duration_seconds_bucket{route!~".*(questions|interview|cv|judge|assist).*"}[5m])))',
  inFlight: 'sum(hirex_http_requests_in_flight)',
  replicasUp: 'count(up{job="hirex-api"} == 1)',
  replicasTotal: 'count(up{job="hirex-api"})',
  eventLoopLagP99: 'max(hirex_nodejs_eventloop_lag_p99_seconds)',
  groq429PerMin: '60 * sum(rate(hirex_groq_rate_limited_total[5m]))',
  groqP95Seconds: 'histogram_quantile(0.95, sum by (le) (rate(hirex_groq_request_duration_seconds_bucket[10m])))',
  judgeP95Seconds: 'histogram_quantile(0.95, sum by (le) (rate(hirex_judge0_run_duration_seconds_bucket[10m])))',
  judgeErrorPct: '100 * sum(rate(hirex_judge0_run_duration_seconds_count{outcome="error"}[10m])) / clamp_min(sum(rate(hirex_judge0_run_duration_seconds_count[10m])), 1e-9)',
  mongoInUse: 'sum(hirex_mongo_pool_checked_out)',
  firingAlerts: 'count(ALERTS{alertstate="firing"})',
};

async function promValue(base, query) {
  const r = await fetch(`${base.replace(/\/$/, '')}/api/v1/query?query=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`prometheus ${r.status}`);
  const d = await r.json();
  const v = Number(d?.data?.result?.[0]?.value?.[1]);
  return Number.isFinite(v) ? v : null;
}

router.get('/system', platformOnly, asyncHandler(async (_req, res) => {
  const base = process.env.PROMETHEUS_URL;
  const local = await instanceSnapshot();
  let cluster = null;
  if (base) {
    try {
      const entries = await Promise.all(Object.entries(PROM_QUERIES).map(async ([k, q]) => [k, await promValue(base, q).catch(() => null)]));
      cluster = Object.fromEntries(entries);
      const alerts = await fetch(`${base.replace(/\/$/, '')}/api/v1/alerts`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);
      cluster.alerts = (alerts?.data?.alerts ?? [])
        .filter((a) => a.state === 'firing')
        .slice(0, 8)
        .map((a) => ({ name: a.labels?.alertname, severity: a.labels?.severity ?? 'warning', summary: a.annotations?.summary ?? '' }));
    } catch {
      cluster = null;
    }
  }
  res.json({
    generatedAt: new Date().toISOString(),
    source: cluster ? 'prometheus' : 'instance',
    grafanaUrl: process.env.GRAFANA_PUBLIC_URL || null,
    cluster,
    instance: local,
  });
}));

export default router;
