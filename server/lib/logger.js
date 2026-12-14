// Structured JSON logs on stdout (one object per line): Docker ships them to Loki, Vercel keeps them in its log view.
import crypto from 'node:crypto';
import { httpBytesIn, httpDuration, httpInFlight, noteRequest } from './metrics.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL ?? 'info'] ?? LEVELS.info;
const pretty = process.env.LOG_FORMAT === 'pretty';

function write(level, msg, fields = {}) {
  if (LEVELS[level] < threshold) return;
  const entry = { time: new Date().toISOString(), level, msg, service: 'hirex-api', ...fields };
  const line = pretty
    ? `${entry.time} ${level.toUpperCase().padEnd(5)} ${msg} ${Object.keys(fields).length ? JSON.stringify(fields) : ''}`
    : JSON.stringify(entry);
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
}

export const log = {
  debug: (msg, f) => write('debug', msg, f),
  info: (msg, f) => write('info', msg, f),
  warn: (msg, f) => write('warn', msg, f),
  error: (msg, f) => write('error', msg, f),
};

const QUIET = new Set(['/api/health', '/api/ready', '/metrics']);

/** Express route template (never the raw URL, which would explode label cardinality). */
function routeOf(req) {
  if (req.route?.path) return `${req.baseUrl ?? ''}${req.route.path}`;
  return req.originalUrl?.startsWith('/api') ? 'unmatched' : 'static';
}

/** Request id, access log line and latency metrics for every request. */
export function requestTelemetry(req, res, next) {
  const id = String(req.headers['x-request-id'] ?? '').slice(0, 64) || crypto.randomUUID();
  req.id = id;
  res.setHeader('x-request-id', id);
  const start = process.hrtime.bigint();
  httpInFlight.inc();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    httpInFlight.dec();
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = routeOf(req);
    const status = res.headersSent ? res.statusCode : 499; // 499: client went away first
    httpDuration.observe({ method: req.method, route, status_code: String(status) }, seconds);
    if (!QUIET.has(req.path) && !req.path.startsWith('/api/admin/system')) noteRequest(seconds, status, route);
    const bytes = Number(req.headers['content-length'] ?? 0);
    if (bytes) httpBytesIn.inc({ route }, bytes);
    if (QUIET.has(req.path) && status < 400) return;
    const fields = { reqId: id, method: req.method, route, status, ms: Math.round(seconds * 1000), user: req.userId ?? undefined };
    if (status >= 500) log.error('request failed', fields);
    else if (seconds > 5 && !/questions|interview|cv|judge|assist/.test(route)) log.warn('slow request', fields);
    else log.info('request', fields);
  };
  res.on('finish', finish);
  res.on('close', finish);
  next();
}
