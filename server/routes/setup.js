// First-run setup and the demo workspace.
//   GET  /api/admin/setup             (platform admin) what is configured, never the values
//   POST /api/admin/setup/demo        open (or create) the caller's demo workspace; returns a demo session
//   POST /api/admin/setup/demo/reset  throw the demo workspace away and build a fresh one
import express from 'express';
import jwt from 'jsonwebtoken';
import { getDb, getRecordingBucket, getSnapshotBucket, pingDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { platformOnly, recruiterScope } from '../lib/orgs.js';
import { mailConfig } from '../lib/mailer.js';
import { razorpayConfig } from '../lib/razorpay.js';
import { createDemo, findDemo, resetDemo } from '../lib/demo.js';

export const setup = express.Router();
setup.use(requireAuth, requireRole('recruiter'), recruiterScope(getDb));

const PLACEHOLDERS = ['replace_with_a_random_secret', '<a_unique_random_password>', 'changeme', 'password'];

setup.get('/', platformOnly, asyncHandler(async (_req, res) => {
  const env = process.env;
  const db = await getDb();
  let dbOk = true;
  try { await pingDb(); } catch { dbOk = false; }
  const [general, pool, realOrgs, demoOrgs] = dbOk ? await Promise.all([
    db.collection('companies').findOne({ slug: 'general', isActive: true }, { projection: { _id: 1 } }),
    db.collection('questionBank').countDocuments({ round: { $in: ['english', 'aptitude', 'ai_technical'] } }, { limit: 50 }),
    db.collection('organizations').countDocuments({ demo: { $ne: true } }),
    db.collection('organizations').countDocuments({ demo: true }),
  ]) : [null, 0, 0, 0];
  const secret = String(env.JWT_SECRET ?? '');
  const adminPw = String(env.ADMIN_PASSWORD ?? '');
  const appUrl = String(env.APP_URL ?? '');
  const checks = [
    { id: 'database', label: 'Database reachable', required: true, ok: dbOk, hint: 'Set MONGODB_URI to a reachable MongoDB.' },
    { id: 'jwt', label: 'Session signing secret', required: true, ok: secret.length >= 32 && !PLACEHOLDERS.includes(secret), hint: 'Set JWT_SECRET to 32+ random characters (openssl rand -hex 32).' },
    { id: 'admin', label: 'Platform admin credentials', required: true, ok: Boolean(env.ADMIN_EMAIL) && adminPw.length >= 10 && !PLACEHOLDERS.includes(adminPw), hint: 'Set ADMIN_EMAIL and a unique ADMIN_PASSWORD of 10+ characters.' },
    { id: 'seed', label: 'Assessment content seeded', required: true, ok: Boolean(general) && pool > 0, hint: 'Run npm run seed once.' },
    { id: 'app_url', label: 'Public app address', required: true, ok: /^https:\/\//.test(appUrl), hint: 'Set APP_URL to the https address of the web app; email links use it.' },
    { id: 'mail', label: 'Email delivery', required: false, ok: mailConfig().configured, hint: 'Set RESEND_API_KEY or SMTP_HOST so schedules, reminders and resets are emailed.' },
    { id: 'ai', label: 'AI marking and question writing', required: false, ok: Boolean(env.GROQ_API_KEY), hint: 'Set GROQ_API_KEY; without it written answers are marked by text similarity.' },
    { id: 'payments', label: 'Payments', required: false, ok: razorpayConfig().enabled, hint: 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to sell Pro and Enterprise.' },
    { id: 'payments_webhook', label: 'Payment webhook', required: false, ok: !razorpayConfig().enabled || razorpayConfig().webhook, hint: 'Set RAZORPAY_WEBHOOK_SECRET so payments settle even if the browser closes.' },
    { id: 'judge0', label: 'Own code runner', required: false, ok: Boolean(env.JUDGE0_URL), hint: 'Coding rounds use the shared public Judge0 unless JUDGE0_URL points at your own.' },
    { id: 'first_org', label: 'First institution', required: false, ok: realOrgs > 0, hint: 'Colleges buy Enterprise from the recruiter sign-in page, or open the demo workspace to look around first.' },
  ];
  res.json({ ready: checks.filter((c) => c.required).every((c) => c.ok), checks, demoWorkspaces: demoOrgs });
}));

const demoSession = (recruiter, orgId) => jwt.sign({ sub: String(recruiter._id), role: 'recruiter', org: String(orgId) }, process.env.JWT_SECRET, { expiresIn: '8h' });

async function openDemo(db, req, { fresh = false } = {}) {
  const demoFor = req.orgId ?? null;
  if (req.org?.demo) throw Object.assign(new Error('You are already in the demo workspace.'), { status: 409 });
  if (fresh) await resetDemo(db, demoFor, { snapshots: await getSnapshotBucket(), recordings: await getRecordingBucket() });
  let org = fresh ? null : await findDemo(db, demoFor);
  let recruiter = org ? await db.collection('users').findOne({ orgId: org._id, role: 'recruiter', demo: true }) : null;
  if (!org || !recruiter) {
    if (org) await resetDemo(db, demoFor, { snapshots: await getSnapshotBucket(), recordings: await getRecordingBucket() });
    const made = await createDemo(db, demoFor);
    org = { _id: made.orgId };
    recruiter = made.recruiter;
  }
  return { token: demoSession(recruiter, org._id), orgId: String(org._id) };
}

setup.post('/demo', asyncHandler(async (req, res) => {
  try {
    res.json(await openDemo(await getDb(), req));
  } catch (err) {
    res.status(err.status ?? 500).json({ error: 'demo_failed', detail: err.message });
  }
}));

setup.post('/demo/reset', asyncHandler(async (req, res) => {
  const db = await getDb();
  // from inside the demo workspace, reset the workspace of whoever opened it
  if (req.org?.demo) {
    const org = await db.collection('organizations').findOne({ _id: req.org._id, demo: true });
    req.orgId = org?.demoFor ? String(org.demoFor) : null;
    req.org = null;
  }
  try {
    res.json(await openDemo(db, req, { fresh: true }));
  } catch (err) {
    res.status(err.status ?? 500).json({ error: 'demo_failed', detail: err.message });
  }
}));
