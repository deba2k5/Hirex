import { MongoClient, GridFSBucket } from 'mongodb';
import { bindDb, mongoCommandFailures, mongoPoolCheckedOut, mongoPoolWait } from './lib/metrics.js';
import { log } from './lib/logger.js';

// MONGODB_DB lets tests and staging use their own database on a shared server.
const DB_NAME = process.env.MONGODB_DB || 'recruitix';

// Cached across invocations: required for correctness on serverless (Vercel), where
// reconnecting on every request would quickly exhaust Atlas's connection limit.
// Pool size: each API replica holds at most MONGO_MAX_POOL connections, so
// replicas × pool must stay under the cluster's connection limit (Atlas M0: 500).
let clientPromise = null;
let client = null;

function getClientPromise() {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error('Missing MONGODB_URI environment variable.');
    }
    const serverless = Boolean(process.env.VERCEL);
    client = new MongoClient(uri, {
      maxPoolSize: Number(process.env.MONGO_MAX_POOL) || (serverless ? 10 : 60),
      minPoolSize: serverless ? 0 : Number(process.env.MONGO_MIN_POOL) || 5,
      maxIdleTimeMS: 60_000,
      waitQueueTimeoutMS: 15_000, // fail fast instead of piling up when the pool is exhausted
      serverSelectionTimeoutMS: 10_000,
      retryWrites: true,
      monitorCommands: true,
    });
    // checkouts complete roughly in order, so a FIFO of start times gives the pool wait
    const waits = [];
    client.on('connectionCheckOutStarted', () => waits.push(process.hrtime.bigint()));
    client.on('connectionCheckedOut', () => {
      mongoPoolCheckedOut.inc();
      const t = waits.shift();
      if (t) mongoPoolWait.observe(Number(process.hrtime.bigint() - t) / 1e9);
    });
    client.on('connectionCheckOutFailed', (e) => {
      waits.shift();
      log.warn('mongo pool checkout failed', { reason: String(e.reason) });
    });
    client.on('connectionCheckedIn', () => mongoPoolCheckedOut.dec());
    client.on('commandFailed', (e) => mongoCommandFailures.inc({ command: e.commandName }));
    clientPromise = client.connect().then(async (c) => {
      if (process.env.ENSURE_INDEXES === 'true') {
        ensureIndexes(c.db(DB_NAME)).catch((err) => log.error('index setup failed', { error: err.message }));
      }
      return c;
    });
    clientPromise.catch(() => {
      clientPromise = null; // let the next request try again
    });
  }
  return clientPromise;
}

export async function getDb() {
  const c = await getClientPromise();
  return c.db(DB_NAME);
}
bindDb(getDb);

/** Readiness: can we reach the primary right now? */
export async function pingDb() {
  const db = await getDb();
  await db.command({ ping: 1 });
  return true;
}

export async function closeDb() {
  if (client) await client.close();
  client = null;
  clientPromise = null;
}

/** Indexes for every hot query path (idempotent; enabled with ENSURE_INDEXES=true). */
export async function ensureIndexes(db) {
  const specs = [
    ['users', { email: 1 }, { unique: true, sparse: true }],
    ['users', { 'auth0.issuer': 1, 'auth0.sub': 1 }, { unique: true, sparse: true }],
    ['users', { role: 1, createdAt: -1 }],
    ['users', { lastSeenAt: -1 }],
    ['examSessions', { userId: 1, companyId: 1, currentRound: 1, status: 1, createdAt: -1 }],
    ['examSessions', { userId: 1, section: 1, createdAt: -1 }],
    ['examSessions', { status: 1, endedAt: -1 }],
    ['examSessions', { createdAt: -1 }],
    ['examResponses', { sessionId: 1, questionId: 1 }],
    ['examResponses', { sessionId: 1, createdAt: 1 }],
    ['questionBank', { companyId: 1, round: 1, sessionId: 1 }],
    ['questionBank', { sessionId: 1, round: 1 }],
    ['codeTests', { key: 1 }, { unique: true }],
    ['codeAssist', { sessionId: 1, questionId: 1 }],
    ['codeSubmissions', { sessionId: 1, questionId: 1 }],
    ['codeReplays', { sessionId: 1, questionId: 1, language: 1, start: 1, seq: 1 }, { unique: true }],
    ['violations', { sessionId: 1, createdAt: 1 }],
    ['voiceInterviewResponses', { sessionId: 1, createdAt: 1 }],
    ['speakingRecordings', { sessionId: 1 }],
    ['candidateCvs', { sessionId: 1 }],
    ['faceEmbeddings', { userId: 1 }],
    ['faceGateAttempts', { sessionId: 1 }],
    ['companies', { slug: 1 }],
  ];
  let made = 0;
  for (const [coll, keys, opts] of specs) {
    try {
      await db.collection(coll).createIndex(keys, { background: true, ...(opts ?? {}) });
      made++;
    } catch (err) {
      // an existing index with other options, or duplicate data under a unique key: log and carry on
      log.warn('index skipped', { collection: coll, keys: JSON.stringify(keys), error: err.message });
    }
  }
  log.info('indexes ready', { count: made });
}

export async function getSnapshotBucket() {
  const db = await getDb();
  return new GridFSBucket(db, { bucketName: 'snapshots' });
}

export async function getRecordingBucket() {
  const db = await getDb();
  return new GridFSBucket(db, { bucketName: 'recordings' });
}
