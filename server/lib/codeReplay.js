// Code replay: the coding editor sends its edits in small chunks while the exam is open; a reviewer can then
// replay how a program was written. Each event is [dt, from, to, text, kind]: dt is milliseconds since the
// chunk's recorder started, [from, to) is the replaced range in the document before the edit, text is what
// went in. Kinds: i typed, p pasted, x dropped, d deleted, u undo/redo, s set by the app (reset, language
// switch, restore); an 's' event replaces the whole document with its text. Pure functions only; the routes live in routes/code.js and routes/codeChecks.js.

export const KINDS = new Set(['i', 'p', 'x', 'd', 'u', 's']);
export const MAX_EVENTS = 2000;        // per chunk
export const MAX_CHUNK_TEXT = 200_000; // characters inserted per chunk
export const MAX_CHUNKS = 400;         // per attempt, question and language
export const MAX_SPAN_MS = 6 * 3600e3;
export const IDLE_MS = 30_000;         // a gap longer than this is not counted as time spent
export const BIG_PASTE = 40;           // characters; smaller pastes are listed in the totals only

const int = (v) => (Number.isInteger(v) ? v : NaN);

/** Validates a chunk's events. Returns { events, stats } or null when anything is malformed. */
export function cleanEvents(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_EVENTS) return null;
  const events = [];
  let text = 0;
  let last = 0;
  for (const e of raw) {
    if (!Array.isArray(e) || e.length !== 5) return null;
    const [dt, from, to, ins, kind] = [int(e[0]), int(e[1]), int(e[2]), e[3], e[4]];
    if (!(dt >= 0 && dt <= MAX_SPAN_MS) || !(from >= 0) || !(to >= from) || typeof ins !== 'string' || !KINDS.has(kind)) return null;
    if (dt < last) return null; // events arrive in order
    last = dt;
    text += ins.length;
    if (text > MAX_CHUNK_TEXT) return null;
    events.push([dt, from, to, ins, kind]);
  }
  return { events, stats: chunkStats(events) };
}

/** Totals for one chunk, stored with it so a whole class can be summarised without replaying every chunk. */
export function chunkStats(events) {
  let typed = 0, pasted = 0, deleted = 0, pastes = 0, bigPastes = 0, largestPaste = 0, activeMs = 0;
  let prev = null;
  for (const [dt, from, to, text, kind] of events) {
    if (prev !== null && dt - prev <= IDLE_MS) activeMs += dt - prev;
    prev = dt;
    if (kind === 's') continue;
    if (kind === 'p' || kind === 'x') {
      pasted += text.length;
      if (text.length) pastes++;
      if (text.length >= BIG_PASTE) bigPastes++;
      largestPaste = Math.max(largestPaste, text.length);
    } else if (kind === 'i') typed += text.length;
    deleted += to - from;
  }
  return { typed, pasted, deleted, pastes, bigPastes, largestPaste, activeMs, firstDt: events[0]?.[0] ?? 0, lastDt: events.at(-1)?.[0] ?? 0 };
}

/** Applies one edit to a document, clamping the range to what is there. A set ('s') replaces everything. */
export function applyEdit(doc, from, to, text, kind) {
  if (kind === 's') return text;
  const a = Math.min(from, doc.length);
  const b = Math.min(Math.max(to, a), doc.length);
  return doc.slice(0, a) + text + doc.slice(b);
}

/**
 * Merges stored chunks ({ start: Date, seq, events }) into one timeline, up to `until` (a Date) if given.
 * Returns { events: [{ at, from, to, text, kind }], final } where at is milliseconds since the first event.
 */
export function buildTimeline(chunks, { until = null } = {}) {
  const sorted = [...chunks].sort((x, y) => (+x.start - +y.start) || (x.seq - y.seq));
  const abs = [];
  for (const c of sorted) for (const [dt, from, to, text, kind] of c.events) abs.push({ t: +c.start + dt, from, to, text, kind });
  // Chunks from one recorder are already ordered; a reload starts a new recorder, so sort by time (stable).
  abs.sort((x, y) => x.t - y.t);
  const kept = until ? abs.filter((e) => e.t <= +until + 5000) : abs;
  const t0 = kept[0]?.t ?? 0;
  let doc = '';
  const events = kept.map((e) => {
    doc = applyEdit(doc, e.from, e.to, e.text, e.kind);
    return { at: e.t - t0, from: e.from, to: e.to, text: e.text, kind: e.kind };
  });
  return { events, final: doc };
}

/** Summary of a whole timeline, for the replay header. */
export function summarize(events, finalCode) {
  let typed = 0, pasted = 0, deleted = 0, activeMs = 0;
  const pastes = [];
  let doc = '';
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (i > 0) { const gap = e.at - events[i - 1].at; if (gap <= IDLE_MS) activeMs += gap; }
    if (e.kind === 'p' || e.kind === 'x') {
      pasted += e.text.length;
      if (e.text.length >= BIG_PASTE) {
        const line = doc.slice(0, Math.min(e.from, doc.length)).split('\n').length;
        pastes.push({ index: i, at: e.at, chars: e.text.length, lines: e.text.split('\n').length, line });
      }
    } else if (e.kind === 'i') typed += e.text.length;
    if (e.kind !== 's') deleted += Math.max(0, Math.min(e.to, doc.length) - Math.min(e.from, doc.length));
    doc = applyEdit(doc, e.from, e.to, e.text, e.kind);
  }
  const input = typed + pasted;
  return {
    durationMs: events.length ? events.at(-1).at : 0,
    activeMs,
    typed,
    pasted,
    deleted,
    pastedPct: input ? Math.round((pasted / input) * 100) : 0,
    pastes,
    matchesSubmission: finalCode == null ? null : normalize(doc) === normalize(finalCode),
  };
}

const normalize = (s) => String(s ?? '').replace(/\r\n?/g, '\n').trimEnd();
