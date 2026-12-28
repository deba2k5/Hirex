// A candidate's own skill-gap report: their score per topic, against classmates when there are enough of them.
import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { oid } from '../lib/orgs.js';
import { skillGapFor } from './placement.js';

export const skillRoutes = express.Router();

skillRoutes.get('/me', requireAuth, requireRole('candidate'), asyncHandler(async (req, res) => {
  const db = await getDb();
  const me = await db.collection('users').findOne({ _id: oid(req.userId) }, { projection: { orgId: 1 } });
  res.set('cache-control', 'no-store');
  res.json({ report: await skillGapFor(db, req.userId, me?.orgId ?? null) });
}));
