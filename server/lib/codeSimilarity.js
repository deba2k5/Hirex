// Code similarity within a batch, by winnowing (the method behind MOSS).
// Each program becomes a token stream that ignores layout, comments, string and number values and identifier
// names, so renaming variables or reformatting does not hide a copy. Token k-grams are hashed and winnowed into a
// fingerprint set; two programs are compared by how many fingerprints they share. Fingerprints in the starter
// code, or shared by most of the batch (the obvious solution), are left out, so common boilerplate does not count.
// A high score is evidence for a person to review, never a verdict.

export const K = 6;          // tokens per k-gram
export const WINDOW = 4;     // winnowing window
export const MIN_FINGERPRINTS = 12;
export const COMMON_SHARE = 0.5; // a fingerprint in more than half the batch (when the batch has 6+) is ignored
export const REPORT_FROM = 40;
export const HIGH = 75;
export const MEDIUM = 55;

const KEYWORDS = new Set(`
and as assert async await break case catch char class const continue def default del delete do double elif else enum
except extends false final finally float for from function global if implements import in instanceof int interface is
lambda let long new none nonlocal not null or pass private protected public raise return self short signed sizeof
static struct super switch this throw throws true try typedef typeof union unsigned using var void volatile while with
yield namespace template typename include define bool boolean string vector map set list dict print println printf
scanf cin cout endl std main input range len append push pop size length auto nullptr`.split(/\s+/).filter(Boolean));

/** Tokens with their line numbers. Comments and whitespace are dropped; names, strings and numbers are generalised. */
export function tokenize(code) {
  const src = String(code ?? '').replace(/\r\n?/g, '\n');
  const out = [];
  let line = 1;
  let i = 0;
  const push = (t) => out.push({ t, line });
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    // comments: // … , # … , /* … */ , and Python docstrings
    if ((c === '/' && src[i + 1] === '/') || c === '#') {
      if (c === '#' && /^#\s*(include|define|import|pragma)/.test(src.slice(i, i + 12))) { push('#'); i++; continue; }
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; }
      i += 2;
      continue;
    }
    if ((c === '"' || c === "'") && src.slice(i, i + 3) === c.repeat(3)) {
      const end = src.indexOf(c.repeat(3), i + 3);
      const stop = end < 0 ? src.length : end + 3;
      for (let j = i; j < stop; j++) if (src[j] === '\n') line++;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      push('S');
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[0-9a-fA-FxX._]/.test(src[j])) j++;
      push('N');
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      push(KEYWORDS.has(word.toLowerCase()) ? word.toLowerCase() : 'V');
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    if (['>>=', '<<=', '===', '!==', '**=', '//=', '...'].includes(three)) { push(three); i += 3; continue; }
    if (['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '->', '::', '<<', '>>', '**', '//', '=>'].includes(two)) { push(two); i += 2; continue; }
    push(c);
    i++;
  }
  return out;
}

function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Winnowed fingerprints: Map(hash -> [first line, last line] of the k-gram), first occurrence kept. */
export function fingerprints(code) {
  const toks = tokenize(code);
  const grams = [];
  for (let i = 0; i + K <= toks.length; i++) {
    grams.push({ h: hash(toks.slice(i, i + K).map((x) => x.t).join(' ')), from: toks[i].line, to: toks[i + K - 1].line });
  }
  const out = new Map();
  if (grams.length <= WINDOW) {
    for (const g of grams) if (!out.has(g.h)) out.set(g.h, [g.from, g.to]);
    return out;
  }
  let last = -1;
  for (let w = 0; w + WINDOW <= grams.length; w++) {
    let min = w;
    for (let j = w; j < w + WINDOW; j++) if (grams[j].h <= grams[min].h) min = j; // rightmost minimum
    if (min !== last) {
      const g = grams[min];
      if (!out.has(g.h)) out.set(g.h, [g.from, g.to]);
      last = min;
    }
  }
  return out;
}

/** Lines of `fp` covered by the shared hashes. */
function linesFor(fp, shared) {
  const lines = new Set();
  for (const h of shared) {
    const r = fp.get(h);
    if (r) for (let l = r[0]; l <= r[1]; l++) lines.add(l);
  }
  return [...lines].sort((a, b) => a - b);
}

/** Compares two fingerprint maps, ignoring `ignore`. Returns { score, aPct, bPct, shared }. */
export function compare(fa, fb, ignore = new Set()) {
  const a = [...fa.keys()].filter((h) => !ignore.has(h));
  const bset = new Set([...fb.keys()].filter((h) => !ignore.has(h)));
  if (a.length < MIN_FINGERPRINTS || bset.size < MIN_FINGERPRINTS) return null;
  const shared = a.filter((h) => bset.has(h));
  const aPct = Math.round((shared.length / a.length) * 100);
  const bPct = Math.round((shared.length / bset.size) * 100);
  return { score: Math.max(aPct, bPct), aPct, bPct, shared };
}

/**
 * Compares every pair of submissions in a batch. Each submission is { id, language, code, ... }.
 * Returns { pairs: [{ a, b, score, aPct, bPct, level }], compared, tooShort, ignored }.
 */
export function compareBatch(subs, { starter = {} } = {}) {
  const prepared = subs.map((s) => ({ ...s, fp: fingerprints(s.code) }));
  const starterFp = new Map(Object.entries(starter).map(([lang, code]) => [lang, new Set(fingerprints(code).keys())]));
  // fingerprints most of the batch shares, per language
  const common = new Map();
  for (const lang of new Set(prepared.map((p) => p.language))) {
    const group = prepared.filter((p) => p.language === lang);
    const counts = new Map();
    for (const p of group) for (const h of p.fp.keys()) counts.set(h, (counts.get(h) ?? 0) + 1);
    const ignore = new Set(starterFp.get(lang) ?? []);
    if (group.length >= 6) for (const [h, n] of counts) if (n / group.length > COMMON_SHARE) ignore.add(h);
    common.set(lang, ignore);
  }
  const pairs = [];
  let tooShort = 0;
  for (const p of prepared) if ([...p.fp.keys()].filter((h) => !common.get(p.language).has(h)).length < MIN_FINGERPRINTS) tooShort++;
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const a = prepared[i];
      const b = prepared[j];
      if (a.language !== b.language || a.userId === b.userId) continue;
      const r = compare(a.fp, b.fp, common.get(a.language));
      if (!r || r.score < REPORT_FROM) continue;
      pairs.push({ a: a.id, b: b.id, score: r.score, aPct: r.aPct, bPct: r.bPct, level: r.score >= HIGH ? 'high' : r.score >= MEDIUM ? 'medium' : 'low' });
    }
  }
  pairs.sort((x, y) => y.score - x.score);
  return { pairs, compared: prepared.length, tooShort, ignored: Object.fromEntries([...common].map(([l, s]) => [l, s.size])) };
}

/** Line-level evidence for one pair: which lines of each program share fingerprints. */
export function pairEvidence(a, b, { starter = {}, batch = [] } = {}) {
  const fa = fingerprints(a.code);
  const fb = fingerprints(b.code);
  const ignore = new Set(starter[a.language] ? fingerprints(starter[a.language]).keys() : []);
  const sameLang = batch.filter((s) => s.language === a.language);
  if (sameLang.length >= 6) {
    const counts = new Map();
    for (const s of sameLang) for (const h of fingerprints(s.code).keys()) counts.set(h, (counts.get(h) ?? 0) + 1);
    for (const [h, n] of counts) if (n / sameLang.length > COMMON_SHARE) ignore.add(h);
  }
  const r = compare(fa, fb, ignore);
  if (!r) return { score: 0, aPct: 0, bPct: 0, aLines: [], bLines: [] };
  return { score: r.score, aPct: r.aPct, bPct: r.bPct, aLines: linesFor(fa, r.shared), bLines: linesFor(fb, r.shared) };
}
