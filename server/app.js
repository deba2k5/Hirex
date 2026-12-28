import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import authRoutes from './routes/auth.js';
import { accountRoutes } from './routes/account.js';
import { ssoRoutes } from './routes/sso.js';
import { auth0Routes } from './routes/auth0.js';
import { systemCheckRoutes } from './routes/systemCheck.js';
import { placementRoutes } from './routes/placement.js';
import { skillRoutes } from './routes/skills.js';
import { codeCheckRoutes } from './routes/codeChecks.js';
import faceRoutes from './routes/face.js';
import companyRoutes from './routes/companies.js';
import examRoutes from './routes/exam.js';
import adminRoutes from './routes/admin.js';
import codeRoutes from './routes/code.js';
import { apiV1, integrationAdmin } from './routes/integrations.js';
import { mcp } from './routes/mcp.js';
import { adminExams, adminMail, candidateExams } from './routes/scheduledExams.js';
import { billing, adminBilling } from './routes/billing.js';
import { adminAnalytics, orgAnalytics } from './routes/analytics.js';
import { orgRoutes } from './routes/orgs.js';
import { adminAudit } from './routes/audit.js';
import { adminReviews, candidateReviews } from './routes/reviews.js';
import { privacy } from './routes/privacy.js';
import { pingDb } from './db.js';
import { templates } from './routes/templates.js';
import { setup } from './routes/setup.js';
import { log, requestTelemetry } from './lib/logger.js';
import { metricsText, registry } from './lib/metrics.js';

const app = express();
app.disable('x-powered-by');
// behind nginx / Vercel: trust the first proxy hop for client IPs and protocol
app.set('trust proxy', 1);

let shuttingDown = false;
export const markShuttingDown = () => {
  shuttingDown = true;
};

app.use(requestTelemetry);
app.use(cors());
app.use(express.json({
  limit: '30mb',
  // Razorpay webhooks are signed over the exact bytes received
  verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/billing/webhook')) req.rawBody = buf; },
})); // snapshots and short speaking recordings are base64 payloads

// liveness: the process is up
app.get('/api/health', (_req, res) => res.json({ ok: true }));
// readiness: this replica can serve traffic (database reachable, not draining)
app.get('/api/ready', async (_req, res) => {
  if (shuttingDown) return res.status(503).json({ ok: false, reason: 'shutting_down' });
  try {
    await pingDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, reason: 'database_unreachable' });
  }
});

// Prometheus scrape endpoint. With METRICS_TOKEN set, a matching bearer token is required.
app.get('/metrics', async (req, res) => {
  const token = process.env.METRICS_TOKEN;
  if (token && req.headers.authorization !== `Bearer ${token}`) return res.status(401).end();
  if (!token && process.env.VERCEL) return res.status(404).end(); // never public on the serverless deployment
  res.set('content-type', registry.contentType);
  res.send(await metricsText());
});

app.use('/api/auth', authRoutes);
app.use('/api/auth', accountRoutes);
app.use('/api/auth/sso', ssoRoutes);
app.use('/api/auth/auth0', auth0Routes);
app.use('/api/system-check', systemCheckRoutes);
app.use('/api/placement', placementRoutes);
app.use('/api/skills', skillRoutes);
app.use('/api/admin/code-checks', codeCheckRoutes);
app.use('/api/face', faceRoutes);
app.use('/api', companyRoutes);
app.use('/api/exam', examRoutes);
app.use('/api/admin/exams', adminExams);
app.use('/api/admin/mail', adminMail);
app.use('/api/admin/templates', templates);
app.use('/api/admin/setup', setup);
app.use('/api/scheduled', candidateExams);
app.use('/api/billing', billing);
app.use('/api/admin/billing', adminBilling);
app.use('/api/admin/analytics', adminAnalytics);
app.use('/api/analytics', orgAnalytics);
app.use('/api/org', orgRoutes);
app.use('/api/admin/audit', adminAudit);
app.use('/api/admin/reviews', adminReviews);
app.use('/api/reviews', candidateReviews);
app.use('/api/privacy', privacy);
app.use('/api/admin', adminRoutes);
app.use('/api/code', codeRoutes);
app.use('/api/integrations', integrationAdmin);
app.use('/api/v1', apiV1);
app.use('/api/mcp', mcp);
app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

// In the container the API also serves the built front end (nginx caches it in front).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (process.env.SERVE_STATIC === 'true' && fs.existsSync(dist)) {
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '365d' }));
  app.use(express.static(dist, { maxAge: '5m', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, _next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  log.error('unhandled error', { reqId: req.id, error: err?.message, stack: err?.stack?.split('\n').slice(0, 4).join(' | ') });
  if (!res.headersSent) res.status(500).json({ error: 'internal_error', requestId: req.id });
});

export default app;
