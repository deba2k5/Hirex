// Plain-language notices shown before the camera, microphone, face enrollment or recording is used, and the
// candidate's recorded choices. Changing a notice's text means bumping its version: everyone is asked again.
// The server checks consent before it stores face data, recordings or snapshots.
import { ObjectId } from 'mongodb';

export const NOTICES = {
  camera: {
    version: '2026-12-28',
    title: 'Camera and screen during exams',
    text: 'During a proctored exam Hirex uses your camera to check that you are present and alone, and asks you to share your screen. '
      + 'Video is analysed in your browser and is not stored. When the proctoring flags something (for example, nobody in view), '
      + 'one still image is saved with the flag so an examiner can check it. Your institution decides how long these images are kept.',
  },
  microphone: {
    version: '2026-12-28',
    title: 'Microphone for spoken answers',
    text: 'Some sections ask you to answer out loud. Your microphone is used only while you answer, and the speech is turned into text to mark it.',
  },
  recording: {
    version: '2026-12-28',
    title: 'Saving your spoken and video answers',
    text: 'Spoken and video answers are saved so an examiner can listen to them when marking or reviewing your result. '
      + 'They are deleted after the period your institution sets, or when you delete your account.',
  },
  face_enrollment: {
    version: '2026-12-28',
    title: 'Face enrollment',
    text: 'To confirm it is you at the start of an exam, Hirex stores a numeric description of your face (not a photo). '
      + 'It is compared only with your own face at the exam gate, is never shared with other organizations, and is deleted with your account. '
      + 'Only a recruiter can reset it.',
  },
};
export const NOTICE_KEYS = Object.keys(NOTICES);

let indexed = null;
const ensureIndexes = (db) => (indexed ??= db.collection('consentRecords').createIndex({ userId: 1, notice: 1, at: -1 }).catch(() => { indexed = null; }));

export async function recordConsent(db, userId, notice, version, choice) {
  await ensureIndexes(db);
  const doc = { _id: new ObjectId(), userId: new ObjectId(String(userId)), notice, version, choice, at: new Date() };
  await db.collection('consentRecords').insertOne(doc);
  return doc;
}

/** The latest choice per notice: { camera: { version, choice, at, current } , ... } */
export async function consentState(db, userId) {
  const rows = await db.collection('consentRecords').find({ userId: new ObjectId(String(userId)) }).sort({ at: -1 }).toArray();
  const out = {};
  for (const r of rows) {
    if (out[r.notice]) continue;
    out[r.notice] = { version: r.version, choice: r.choice, at: r.at, current: r.version === NOTICES[r.notice]?.version };
  }
  return out;
}

/** True when the candidate accepted the current version of the notice. */
export async function hasConsent(db, userId, notice) {
  const latest = await db.collection('consentRecords').find({ userId: new ObjectId(String(userId)), notice }).sort({ at: -1 }).limit(1).next();
  return Boolean(latest && latest.choice === 'accepted' && latest.version === NOTICES[notice].version);
}

export const consentRequired = (res, notice) => res.status(428).json({
  error: 'consent_required',
  notice,
  version: NOTICES[notice].version,
  detail: `Please read and accept "${NOTICES[notice].title}" first.`,
});
