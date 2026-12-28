import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { isValidEmbedding, euclideanDistance, THRESHOLD } from '../lib/faceMatch.js';
import { enrollOnce } from '../lib/faceGate.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { consentRequired, hasConsent } from '../lib/consent.js';

const router = express.Router();

// First enrollment only: a recruiter must clear the stored face (DELETE /api/admin/candidates/:id/face) before another.
router.post('/enroll', requireAuth, asyncHandler(async (req, res) => {
  const { embedding } = req.body ?? {};
  if (!isValidEmbedding(embedding)) {
    return res.status(400).json({ error: 'invalid_embedding', detail: 'embedding must be an array of 128 finite numbers' });
  }

  const db = await getDb();
  const userId = new ObjectId(req.userId);
  const now = new Date();

  // a deleted candidate's token stays valid until it expires; it must not store a face again
  if (!(await db.collection('users').findOne({ _id: userId }, { projection: { _id: 1 } }))) return res.status(404).json({ error: 'user_not_found' });
  if (!(await hasConsent(db, userId, 'face_enrollment'))) return consentRequired(res, 'face_enrollment');
  if (!(await enrollOnce(db, userId, embedding, now))) {
    return res.status(409).json({ error: 'already_enrolled', detail: 'Your face is already enrolled. Ask your recruiter to reset it if you need to enroll again.' });
  }

  await db.collection('users').updateOne(
    { _id: userId },
    { $set: { faceEnrolled: true, enrollmentStatus: 'completed', updatedAt: now } },
  );

  res.json({ ok: true });
}));

// Identity-only distance check — used by the exam face gate and continuous proctoring re-verify.
// Always 1:1 (caller's own stored embedding), resolved from the JWT, never a client-supplied id.
router.post('/match', requireAuth, asyncHandler(async (req, res) => {
  const { embedding } = req.body ?? {};
  if (!isValidEmbedding(embedding)) {
    return res.status(400).json({ error: 'invalid_embedding' });
  }

  const db = await getDb();
  const stored = await db.collection('faceEmbeddings').findOne({ userId: new ObjectId(req.userId) });
  if (!stored) return res.status(404).json({ error: 'no_enrollment' });

  const distance = euclideanDistance(embedding, stored.embedding);
  res.json({ match: distance <= THRESHOLD, distance, threshold: THRESHOLD });
}));

export default router;
