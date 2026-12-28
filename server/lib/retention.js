// Retention of recordings, proctoring snapshots and face templates, per organization.
// An organization sets how many days to keep them after an attempt ends; candidates outside an organization
// follow RETENTION_RECORDINGS_DAYS / RETENTION_SNAPSHOTS_DAYS / RETENTION_FACE_DAYS. No setting means kept until deletion.
// A face template counts from the candidate's last finished attempt (or enrollment, if they never sat one) and is
// never removed while an attempt is open; the candidate enrolls again before their next exam.
// Purging is idempotent (a purged row has no file id left) and every run that removes something is audited.
import { recordAudit } from './audit.js';
import { log } from './logger.js';

const DAY = 86_400_000;
const BATCH = 500;
export const MAX_RETENTION_DAYS = 3650;

export function retentionDays(org, env = process.env) {
  const pick = (own, fallback) => {
    const n = own ?? (fallback ? Number(fallback) : null);
    return Number.isFinite(n) && n > 0 ? Math.min(MAX_RETENTION_DAYS, Math.round(n)) : null;
  };
  return {
    recordingsDays: pick(org?.retention?.recordingsDays, env.RETENTION_RECORDINGS_DAYS),
    snapshotsDays: pick(org?.retention?.snapshotsDays, env.RETENTION_SNAPSHOTS_DAYS),
    faceDays: pick(org?.retention?.faceDays, env.RETENTION_FACE_DAYS),
  };
}

async function removeFile(bucket, id) {
  try {
    await bucket.delete(id);
  } catch (err) {
    if (!/file not found/i.test(String(err?.message))) throw err;
  }
}

async function endedSessions(db, userFilter, cutoff) {
  const users = (await db.collection('users').find({ role: 'candidate', ...userFilter }).project({ _id: 1 }).toArray()).map((u) => u._id);
  if (!users.length) return [];
  return (await db.collection('examSessions').find({ userId: { $in: users }, endedAt: { $lt: cutoff } }).project({ _id: 1 }).toArray()).map((s) => s._id);
}

/** Face templates of candidates in scope whose last activity is older than the cutoff and who have no open attempt. */
async function staleFaces(db, userFilter, cutoff) {
  const users = (await db.collection('users').find({ role: 'candidate', ...userFilter }).project({ _id: 1 }).toArray()).map((u) => u._id);
  if (!users.length) return [];
  const faces = await db.collection('faceEmbeddings').find({ userId: { $in: users } }).project({ userId: 1, createdAt: 1, updatedAt: 1 }).toArray();
  if (!faces.length) return [];
  const activity = await db.collection('examSessions').aggregate([
    { $match: { userId: { $in: faces.map((f) => f.userId) } } },
    { $group: { _id: '$userId', lastEnded: { $max: '$endedAt' }, open: { $sum: { $cond: [{ $ifNull: ['$endedAt', false] }, 0, 1] } } } },
  ]).toArray();
  const byUser = new Map(activity.map((a) => [String(a._id), a]));
  return faces.filter((f) => {
    const a = byUser.get(String(f.userId));
    if (a?.open) return false;
    const enrolled = f.updatedAt ?? f.createdAt ?? null;
    const last = [a?.lastEnded, enrolled].filter(Boolean).reduce((m, d) => (d > m ? d : m), new Date(0));
    return last < cutoff;
  });
}

/** Purges one scope (an organization, or candidates without one). Returns { recordings, snapshots, faces }. */
export async function purgeScope(db, { userFilter, days, buckets, now = new Date() }) {
  const out = { recordings: 0, snapshots: 0, faces: 0 };
  if (days.recordingsDays) {
    const sessions = await endedSessions(db, userFilter, new Date(now.getTime() - days.recordingsDays * DAY));
    for (let i = 0; i < sessions.length; i += BATCH) {
      const ids = sessions.slice(i, i + BATCH);
      for (const name of ['speakingRecordings', 'voiceInterviewResponses']) {
        const rows = await db.collection(name).find({ sessionId: { $in: ids }, fileId: { $ne: null } }).project({ fileId: 1 }).toArray();
        for (const r of rows) await removeFile(buckets.recordings, r.fileId);
        if (rows.length) await db.collection(name).updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { fileId: null, mediaPurgedAt: now } });
        out.recordings += rows.length;
      }
      // files whose row is gone (a restarted interview, a failed insert) are found by their tag
      const tagged = await buckets.recordings.find({ 'metadata.sessionId': { $in: ids } }).project({ _id: 1 }).toArray();
      for (const f of tagged) await removeFile(buckets.recordings, f._id);
      out.recordings += tagged.length;
    }
  }
  if (days.snapshotsDays) {
    const sessions = await endedSessions(db, userFilter, new Date(now.getTime() - days.snapshotsDays * DAY));
    for (let i = 0; i < sessions.length; i += BATCH) {
      const rows = await db.collection('violations').find({ sessionId: { $in: sessions.slice(i, i + BATCH) }, snapshotFileId: { $ne: null } }).project({ snapshotFileId: 1 }).toArray();
      for (const r of rows) await removeFile(buckets.snapshots, r.snapshotFileId);
      if (rows.length) await db.collection('violations').updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { snapshotFileId: null, snapshotPurgedAt: now } });
      out.snapshots += rows.length;
    }
  }
  if (days.faceDays) {
    const faces = await staleFaces(db, userFilter, new Date(now.getTime() - days.faceDays * DAY));
    for (let i = 0; i < faces.length; i += BATCH) {
      const userIds = faces.slice(i, i + BATCH).map((f) => f.userId);
      const { deletedCount } = await db.collection('faceEmbeddings').deleteMany({ userId: { $in: userIds } });
      await db.collection('users').updateMany({ _id: { $in: userIds } }, { $set: { faceEnrolled: false, enrollmentStatus: 'pending', faceExpiredAt: now, updatedAt: now } });
      out.faces += deletedCount;
    }
  }
  return out;
}

const SYSTEM = { role: 'system', userId: null };

/** One pass over every organization and over candidates without one. */
export async function runRetention(db, buckets, { now = new Date(), env = process.env } = {}) {
  const results = [];
  const orgs = await db.collection('organizations').find({}).project({ retention: 1, name: 1 }).toArray();
  const scopes = [
    ...orgs.map((o) => ({ orgId: o._id, userFilter: { orgId: o._id }, days: retentionDays(o, env) })),
    { orgId: null, userFilter: { orgId: null }, days: retentionDays(null, env) },
  ];
  for (const scope of scopes) {
    if (!scope.days.recordingsDays && !scope.days.snapshotsDays && !scope.days.faceDays) continue;
    const r = await purgeScope(db, { ...scope, buckets, now });
    if (r.recordings || r.snapshots || r.faces) {
      await recordAudit(db, SYSTEM, { action: 'retention.purge', orgId: scope.orgId, target: { type: 'organization', id: scope.orgId, label: 'Retention job' }, after: { ...r, ...scope.days } });
      results.push({ orgId: scope.orgId ? String(scope.orgId) : null, ...r });
    }
  }
  return results;
}

/** Runs retention at most once an hour across all replicas. */
export async function maybeRunRetention(db, buckets, now = new Date()) {
  try {
    await db.collection('schedulerLocks').findOneAndUpdate(
      { _id: 'retention', until: { $lt: now } },
      { $set: { until: new Date(now.getTime() + 3600_000), lastRunAt: now } },
      { upsert: true },
    );
  } catch (err) {
    if (err?.code === 11000) return null; // ran within the last hour
    throw err;
  }
  try {
    return await runRetention(db, buckets, { now });
  } catch (err) {
    log.warn('retention run failed', { error: err.message });
    return null;
  }
}
