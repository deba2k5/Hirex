// Product analytics. See docs/ANALYTICS.md.
//   GET /api/admin/analytics       (platform admin) funnel, retention and per-organization activation
//   GET/PUT /api/analytics/opt-out (institution recruiter) stop recording events for the institution
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { platformOnly, recruiterScope } from '../lib/orgs.js';
import { analyticsOn, analyticsSummary, forgetOrg } from '../lib/analytics.js';
import { recordAudit } from '../lib/audit.js';

export const adminAnalytics = express.Router();
adminAnalytics.use(requireAuth, requireRole('recruiter'), platformOnly);
adminAnalytics.get('/', asyncHandler(async (req, res) => {
  const include = String(req.query.include ?? 'real').split(',').filter((t) => ['real', 'test', 'demo'].includes(t));
  const valid = (v) => (v && !Number.isNaN(Date.parse(v)) ? v : null);
  res.json({ enabled: analyticsOn(), ...(await analyticsSummary(await getDb(), { from: valid(req.query.from), to: valid(req.query.to), include: include.length ? include : ['real'] })) });
}));

export const orgAnalytics = express.Router();
orgAnalytics.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb, { allowExpired: true }));
orgAnalytics.get('/opt-out', asyncHandler(async (req, res) => {
  if (!req.orgId) return res.json({ optOut: !analyticsOn(), platform: true });
  const db = await getDb();
  const org = await db.collection('organizations').findOne({ _id: new ObjectId(req.orgId) }, { projection: { analyticsOptOut: 1 } });
  res.json({ optOut: Boolean(org?.analyticsOptOut) || !analyticsOn() });
}));
orgAnalytics.put('/opt-out', asyncHandler(async (req, res) => {
  if (!req.orgId) return res.status(400).json({ error: 'invalid_input', detail: 'The platform switch is ANALYTICS=off.' });
  const optOut = req.body?.optOut === true;
  const db = await getDb();
  await db.collection('organizations').updateOne({ _id: new ObjectId(req.orgId) }, { $set: { analyticsOptOut: optOut } });
  if (optOut) await db.collection('analyticsEvents').deleteMany({ orgId: new ObjectId(req.orgId) });
  forgetOrg(req.orgId);
  await recordAudit(db, req, { action: 'org.analytics_opt_out', target: { type: 'organization', id: req.orgId }, after: { optOut } });
  res.json({ optOut });
}));
