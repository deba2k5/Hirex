// Permanent deletion of a candidate's data.
// A new collection that stores a sessionId must be added here, or its rows outlive the candidate.
export const SESSION_COLLECTIONS = [
  'examResponses', 'candidateCvs', 'violations', 'speakingRecordings', 'voiceInterviewResponses',
  'faceGateAttempts', 'questionBank', 'codeSubmissions', 'codeReplays', 'codeAssist', 'reviewRequests', 'assistiveEvents',
];

/** Deletes a stored file; one that is already gone is fine, so an interrupted deletion can be retried. */
async function deleteFile(bucket, id) {
  try {
    await bucket.delete(id);
  } catch (err) {
    if (!/file not found/i.test(String(err?.message))) throw err;
  }
}

/** Deletes a session and everything recorded in it. The session goes last, so a failed run can be repeated. */
export async function deleteSessionData(db, session, { snapshots, recordings }) {
  const sessionId = session._id;
  const [violations, speaking, voice, tagged] = await Promise.all([
    db.collection('violations').find({ sessionId }).project({ snapshotFileId: 1 }).toArray(),
    db.collection('speakingRecordings').find({ sessionId }).project({ fileId: 1 }).toArray(),
    db.collection('voiceInterviewResponses').find({ sessionId }).project({ fileId: 1 }).toArray(),
    // recordings whose row is already gone (a restarted interview, a failed insert) are found by their tag
    recordings.find({ 'metadata.sessionId': sessionId }).project({ _id: 1 }).toArray(),
  ]);
  const unique = (ids) => [...new Map(ids.filter(Boolean).map((id) => [String(id), id])).values()];
  await Promise.all([
    ...unique(violations.map((v) => v.snapshotFileId)).map((id) => deleteFile(snapshots, id)),
    ...unique([...speaking, ...voice].map((r) => r.fileId).concat(tagged.map((f) => f._id))).map((id) => deleteFile(recordings, id)),
  ]);
  await Promise.all(SESSION_COLLECTIONS.map((name) => db.collection(name).deleteMany({ sessionId })));
  await db.collection('examSessions').deleteOne({ _id: sessionId });
}

/** Deletes a candidate's account and data. Paid payment records stay for accounting. */
export async function deleteCandidateData(db, candidate, buckets) {
  const userId = candidate._id;
  const sessions = await db.collection('examSessions').find({ userId }).toArray();
  for (const session of sessions) await deleteSessionData(db, session, buckets);
  await Promise.all([
    db.collection('faceEmbeddings').deleteMany({ userId }),
    db.collection('payments').deleteMany({ userId, status: { $ne: 'paid' } }),
    // exam emails hold the candidate's name and address, and may still be queued to send
    db.collection('mailOutbox').deleteMany({ userId }),
    db.collection('consentRecords').deleteMany({ userId }),
    db.collection('accommodations').deleteMany({ userId }),
    db.collection('reviewRequests').deleteMany({ userId }),
  ]);
  await db.collection('users').deleteOne({ _id: userId, role: 'candidate' });
  return sessions.length;
}
