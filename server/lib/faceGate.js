// Exam face gate rules. The browser computes both the face embedding and the blink check, so a direct
// API caller can forge either one: they may send a candidate back to retry, but never open an exam.
// Only a recruiter's approval (POST /api/admin/sessions/:id/face-approve) does that.
export const MAX_FACE_GATE_ATTEMPTS = 3;
export const GATE_PENDING = 'face_gate_pending';
export const GATE_REVIEW = 'pending_manual_review';

/** What one attempt leads to: a retry, or a recruiter's review. There is deliberately no "unlocked" outcome. */
export function gateOutcome({ identityPassed, livenessClaimed, previousAttempts = 0 }) {
  if (identityPassed && livenessClaimed) {
    return { status: GATE_REVIEW, attempts: previousAttempts, reason: 'manual_review' };
  }
  const attempts = previousAttempts + 1;
  if (attempts >= MAX_FACE_GATE_ATTEMPTS) return { status: GATE_REVIEW, attempts, reason: 'max_attempts' };
  return { status: GATE_PENDING, attempts, reason: identityPassed ? 'liveness' : 'identity' };
}

/**
 * Stores a candidate's first face embedding; an existing one is never replaced. Returns false when already enrolled.
 * _id = userId makes simultaneous first enrollments collide instead of both being stored.
 */
export async function enrollOnce(db, userId, embedding, now = new Date()) {
  try {
    const r = await db.collection('faceEmbeddings').updateOne(
      { userId },
      { $setOnInsert: { _id: userId, embedding, model: 'face-api-facerecognition-128', sampleCount: 1, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    return r.upsertedCount === 1;
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
}

/** Scheduled exams start at the face gate unless FACE_GATE_SCHEDULED=off. Practice sections never do. */
export const scheduledFaceGateOn = (env = process.env) => String(env.FACE_GATE_SCHEDULED ?? 'on').toLowerCase() !== 'off';

/** True while a session waits at the gate or for a recruiter's approval: its paper stays closed. */
export const heldAtGate = (session) => session?.status === GATE_PENDING || session?.status === GATE_REVIEW;

/**
 * The status a scheduled attempt gets when the candidate (re)joins. An attempt that never cleared the
 * gate goes back to it (a review already requested stays requested); a cleared one carries on.
 */
export function rejoinStatus(session, gateOn) {
  // attempts begun before the gate existed have no faceGatePassedAt field at all: they carry on
  if (!gateOn || session.faceGatePassedAt || !('faceGatePassedAt' in session)) return 'in_progress';
  return session.status === GATE_REVIEW ? GATE_REVIEW : GATE_PENDING;
}
