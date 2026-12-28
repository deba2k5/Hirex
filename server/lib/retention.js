// Retention of recordings and proctoring snapshots, per organization.
// An organization sets how many days to keep them after an attempt ends; candidates outside an organization
// follow RETENTION_RECORDINGS_DAYS / RETENTION_SNAPSHOTS_DAYS. No setting means kept until deletion.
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

/** Purges one scope (an organization, or candidates without one). Returns { recordings, snapshots }. */
export async function purgeScope(db, { userFilter, days, buckets, now = new Date() }) {
  const out = { recordings: 0, snapshots: 0 };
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
    if (!scope.days.recordingsDays && !scope.days.snapshotsDays) continue;
    const r = await purgeScope(db, { ...scope, buckets, now });
    if (r.recordings || r.snapshots) {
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
