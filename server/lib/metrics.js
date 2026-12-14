// Prometheus metrics for the Hirex API. Scraped from GET /metrics by Prometheus; summarised for the admin console.
import client from 'prom-client';

export const registry = new client.Registry();
registry.setDefaultLabels({ service: 'hirex-api', instance_id: process.env.HOSTNAME || `pid-${process.pid}` });
client.collectDefaultMetrics({ register: registry, prefix: 'hirex_', eventLoopMonitoringPrecision: 20 });

const metric = (Kind, cfg) => new Kind({ ...cfg, registers: [registry] });

/* ----------------------------------------------------------------- HTTP */
export const httpDuration = metric(client.Histogram, {
  name: 'hirex_http_request_duration_seconds',
  help: 'API request latency',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
});
export const httpInFlight = metric(client.Gauge, { name: 'hirex_http_requests_in_flight', help: 'Requests being served right now' });
export const httpBytesIn = metric(client.Counter, { name: 'hirex_http_request_bytes_total', help: 'Request body bytes received', labelNames: ['route'] });

/* ----------------------------------------------------------------- exam business events */
export const examSessions = metric(client.Counter, {
  name: 'hirex_exam_sessions_total',
  help: 'Exam attempts by lifecycle event (started, resumed, submitted, abandoned)',
  labelNames: ['section', 'event'],
});
export const violations = metric(client.Counter, { name: 'hirex_proctor_violations_total', help: 'Proctoring flags raised', labelNames: ['type', 'severity'] });
export const authEvents = metric(client.Counter, { name: 'hirex_auth_events_total', help: 'Sign-ups, logins and failures', labelNames: ['event'] });
export const activeSessions = metric(client.Gauge, { name: 'hirex_exam_active_sessions', help: 'Attempts currently in progress (from the database)', labelNames: ['section'] });
export const liveCandidates = metric(client.Gauge, { name: 'hirex_live_candidates', help: 'Candidates whose app pinged in the last 90 s' });

/* ----------------------------------------------------------------- upstream dependencies */
export const groqDuration = metric(client.Histogram, {
  name: 'hirex_groq_request_duration_seconds',
  help: 'Groq API latency (one HTTP call, including 429 retries)',
  labelNames: ['endpoint', 'outcome'],
  buckets: [0.25, 0.5, 1, 2, 4, 8, 15, 30, 60],
});
export const groqRateLimited = metric(client.Counter, { name: 'hirex_groq_rate_limited_total', help: 'Groq 429 responses (each one is retried after the hinted delay)' });
export const judgeDuration = metric(client.Histogram, {
  name: 'hirex_judge0_run_duration_seconds',
  help: 'Code-runner latency per program run',
  labelNames: ['language', 'outcome'],
  buckets: [0.25, 0.5, 1, 2, 4, 8, 15, 30],
});
export const questionGeneration = metric(client.Counter, {
  name: 'hirex_question_generation_total',
  help: 'AI question top-ups by outcome; "questions" counts accepted questions',
  labelNames: ['round', 'kind', 'outcome'],
});
export const questionGenerationDuration = metric(client.Histogram, {
  name: 'hirex_question_generation_duration_seconds',
  help: 'Time to write and verify a batch of new questions',
  labelNames: ['round', 'kind'],
  buckets: [2, 5, 10, 20, 40, 60, 90, 120, 180, 240],
});
export const generationQueue = metric(client.Gauge, { name: 'hirex_question_generation_queue', help: 'Background question-generation jobs waiting or running' });

/* ----------------------------------------------------------------- MongoDB pool (fed by driver events in db.js) */
export const mongoPoolCheckedOut = metric(client.Gauge, { name: 'hirex_mongo_pool_checked_out', help: 'MongoDB connections in use' });
export const mongoPoolWait = metric(client.Histogram, {
  name: 'hirex_mongo_pool_wait_seconds',
  help: 'Time waiting for a free MongoDB connection',
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5],
});
export const mongoCommandFailures = metric(client.Counter, { name: 'hirex_mongo_command_failures_total', help: 'Failed MongoDB commands', labelNames: ['command'] });

/* ----------------------------------------------------------------- rolling 5-minute window (for the console) */
const WINDOW_MS = 5 * 60_000;
const recent = []; // { t, s, status, ai }
export function noteRequest(seconds, status, route) {
  recent.push({ t: Date.now(), s: seconds, status, ai: /questions|interview|cv|judge|assist/.test(route) });
  if (recent.length > 50_000) recent.splice(0, recent.length - 50_000);
}
function windowStats() {
  const cutoff = Date.now() - WINDOW_MS;
  while (recent.length && recent[0].t < cutoff) recent.shift();
  const core = recent.filter((r) => !r.ai).map((r) => r.s).sort((a, b) => a - b);
  const errors = recent.filter((r) => r.status >= 500).length;
  return {
    windowRequests: recent.length,
    rps: Math.round((recent.length / (WINDOW_MS / 1000)) * 10) / 10,
    errorRatePct: recent.length ? Math.round((errors / recent.length) * 1000) / 10 : 0,
    p95Seconds: core.length ? core[Math.min(core.length - 1, Math.floor(core.length * 0.95))] : null,
  };
}

/** Time an async call into a histogram with an ok/error outcome label. */
export async function timed(histogram, labels, fn) {
  const end = histogram.startTimer(labels);
  try {
    const out = await fn();
    end({ outcome: labels.outcome ?? 'ok' });
    return out;
  } catch (err) {
    end({ outcome: 'error' });
    throw err;
  }
}

/* ----------------------------------------------------------------- database-backed gauges, refreshed on scrape */
let gaugeRefresh = 0;
let getDbRef = null;
export function bindDb(getDb) {
  getDbRef = getDb;
}

async function refreshBusinessGauges() {
  if (!getDbRef || Date.now() - gaugeRefresh < 10_000) return;
  gaugeRefresh = Date.now();
  try {
    const db = await getDbRef();
    const [bySection, live] = await Promise.all([
      db.collection('examSessions').aggregate([
        { $match: { status: 'in_progress' } },
        { $group: { _id: { $ifNull: ['$section', '$currentRound'] }, n: { $sum: 1 } } },
      ]).toArray(),
      db.collection('users').countDocuments({ lastSeenAt: { $gte: new Date(Date.now() - 90_000) } }),
    ]);
    activeSessions.reset();
    for (const row of bySection) activeSessions.set({ section: String(row._id ?? 'unknown') }, row.n);
    liveCandidates.set(live);
  } catch {
    /* metrics must never break the scrape */
  }
}

export async function metricsText() {
  await refreshBusinessGauges();
  return registry.metrics();
}

/** A compact, human-readable snapshot of this instance (for the admin console when Prometheus is not configured). */
export async function instanceSnapshot() {
  await refreshBusinessGauges();
  const json = await registry.getMetricsAsJSON();
  const find = (name) => json.find((m) => m.name === name)?.values ?? [];
  const sum = (name, pred = () => true) => find(name).filter(pred).reduce((n, v) => n + v.value, 0);
  const durCount = (pred) => sum('hirex_http_request_duration_seconds', (v) => v.metricName?.endsWith('_count') && pred(v.labels));
  const total = durCount(() => true);
  const w = windowStats();

  return {
    source: 'instance',
    uptimeSec: Math.round(process.uptime()),
    requests: total,
    windowRequests: w.windowRequests,
    rps: w.rps,
    errorRatePct: w.errorRatePct,
    p95Seconds: w.p95Seconds,
    inFlight: sum('hirex_http_requests_in_flight'),
    activeSessions: Object.fromEntries(find('hirex_exam_active_sessions').map((v) => [v.labels.section, v.value])),
    liveCandidates: sum('hirex_live_candidates'),
    groqRateLimited: sum('hirex_groq_rate_limited_total'),
    groqCalls: sum('hirex_groq_request_duration_seconds', (v) => v.metricName?.endsWith('_count')),
    judgeRuns: sum('hirex_judge0_run_duration_seconds', (v) => v.metricName?.endsWith('_count')),
    judgeErrors: sum('hirex_judge0_run_duration_seconds', (v) => v.metricName?.endsWith('_count') && v.labels.outcome === 'error'),
    generatedQuestions: sum('hirex_question_generation_total', (v) => v.labels.outcome === 'questions'),
    heapMb: Math.round(process.memoryUsage().heapUsed / 1048576),
    mongoInUse: sum('hirex_mongo_pool_checked_out'),
  };
}
