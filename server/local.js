import 'dotenv/config';
import app, { markShuttingDown } from './app.js';
import { closeDb } from './db.js';
import { log } from './lib/logger.js';
import { maybeTick } from './lib/scheduler.js';

const port = Number(process.env.PORT) || 8787;
const server = app.listen(port, () => {
  log.info(`Hirex API listening on http://localhost:${port}`, { port, pid: process.pid });
});
// keep-alive must outlive the load balancer's idle timeout, or nginx sees random 502s
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 300_000; // question generation and interview turns can be long

// Mail agent + exam clock: every replica ticks; a lease in Mongo lets only one of them work at a time.
const ticker = process.env.SCHEDULER === 'off' ? null : setInterval(() => void maybeTick(), 30_000);
ticker?.unref();

// Graceful shutdown: fail readiness, stop accepting, let in-flight requests finish, then close Mongo.
let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  markShuttingDown();
  if (ticker) clearInterval(ticker);
  log.info('shutting down', { signal });
  const grace = Number(process.env.SHUTDOWN_GRACE_MS) || 25_000;
  const force = setTimeout(() => {
    log.warn('forced exit after grace period', { graceMs: grace });
    process.exit(1);
  }, grace);
  force.unref();
  // give the load balancer a moment to notice the failing readiness probe
  await new Promise((r) => setTimeout(r, Number(process.env.SHUTDOWN_DRAIN_MS) || 3_000));
  server.close(async () => {
    await closeDb().catch(() => {});
    log.info('shutdown complete');
    process.exit(0);
  });
  server.closeIdleConnections?.();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => log.error('unhandled rejection', { error: String(reason?.message ?? reason) }));
process.on('uncaughtException', (err) => {
  log.error('uncaught exception', { error: err.message, stack: err.stack?.split('\n').slice(0, 4).join(' | ') });
  void shutdown('uncaughtException');
});
