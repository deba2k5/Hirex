// Tiny in-process TTL cache with request coalescing. Each API replica keeps its own copy: only use it for data
// that is immutable or may be a few seconds stale (companies, pool questions, a session's fixed question list).
// Under load this removes most database round trips from the hot exam paths.

const stores = new Map();

function store(name, max) {
  if (!stores.has(name)) stores.set(name, { map: new Map(), max });
  return stores.get(name);
}

/** Get `key` from cache `name`, computing it with `fn` once per TTL; concurrent misses share one call. */
export async function cached(name, key, ttlMs, fn, { max = 5000 } = {}) {
  const s = store(name, max);
  const hit = s.map.get(key);
  const now = Date.now();
  if (hit && hit.expires > now) return hit.promise;
  const promise = Promise.resolve().then(fn);
  s.map.set(key, { promise, expires: now + ttlMs });
  promise.catch(() => s.map.delete(key)); // never cache failures
  if (s.map.size > s.max) {
    // drop the oldest entries (Map keeps insertion order)
    const drop = s.map.size - s.max;
    let i = 0;
    for (const k of s.map.keys()) {
      if (i++ >= drop) break;
      s.map.delete(k);
    }
  }
  return promise;
}

export function invalidate(name, key) {
  const s = stores.get(name);
  if (!s) return;
  if (key === undefined) s.map.clear();
  else s.map.delete(key);
}

/** Load questionBank docs by id; shared-pool questions (no sessionId) never change, so they are cached. */
export async function questionsById(db, ids) {
  const out = new Map();
  const missing = [];
  for (const id of ids) {
    const hit = stores.get('question')?.map.get(String(id));
    if (hit && hit.expires > Date.now()) out.set(String(id), await hit.promise);
    else missing.push(id);
  }
  if (missing.length) {
    const docs = await db.collection('questionBank').find({ _id: { $in: missing } }).toArray();
    const s = store('question', 20000);
    for (const d of docs) {
      out.set(String(d._id), d);
      if (!d.sessionId) s.map.set(String(d._id), { promise: Promise.resolve(d), expires: Date.now() + 30 * 60_000 });
    }
  }
  return out;
}
