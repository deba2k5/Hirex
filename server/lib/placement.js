// Placement cell roster: a CSV of students with branch, batch and CGPA, joined to their Hirex attempts.
// The roster is kept per organization and matched to student accounts by email, so a student who has not
// signed up yet still appears (as "not joined") and picks up their row the moment they join.

export const MAX_ROWS = 5000;
export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const SECTIONS = {
  english: 'englishPct',
  aptitude: 'aptitudePct',
  ai_technical: 'aiTechnicalPct',
  coding1: 'coding1Pct',
  coding2: 'coding2Pct',
  technical_interview: 'technical_interviewPct',
};
export const FINISHED = ['submitted', 'auto_submitted'];

const HEADERS = {
  email: ['email', 'email id', 'email address', 'mail', 'e-mail'],
  name: ['name', 'full name', 'student name', 'student'],
  enrollmentNo: ['enrollment', 'enrollment no', 'enrollment number', 'enrolment no', 'roll', 'roll no', 'roll number', 'registration no', 'reg no', 'enrollmentno', 'usn'],
  branch: ['branch', 'department', 'dept', 'stream', 'programme', 'program', 'course'],
  batch: ['batch', 'passing year', 'year of passing', 'graduation year', 'pass out year', 'passout year', 'graduating year'],
  cgpa: ['cgpa', 'gpa', 'cg', 'cpi', 'sgpa'],
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const norm = (h) => String(h).replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');

/** Splits CSV text into rows of cells. Handles quoted cells, doubled quotes, commas and newlines in quotes. */
export function splitCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** Parses a roster CSV. Returns { rows, errors, columns } with rows keyed by email (the last one wins). */
export function parseRoster(text) {
  const errors = [];
  if (typeof text !== 'string' || !text.trim()) return { rows: [], errors: [{ line: 0, message: 'The file is empty.' }], columns: [] };
  if (Buffer.byteLength(text) > MAX_CSV_BYTES) return { rows: [], errors: [{ line: 0, message: 'The file is larger than 2 MB.' }], columns: [] };
  const table = splitCsv(text);
  const head = table[0].map(norm);
  const col = {};
  for (const [field, names] of Object.entries(HEADERS)) {
    const i = head.findIndex((h) => names.includes(h));
    if (i >= 0) col[field] = i;
  }
  if (col.email === undefined) return { rows: [], errors: [{ line: 1, message: 'Add an "email" column. The first row must be the column names.' }], columns: Object.keys(col) };
  if (table.length - 1 > MAX_ROWS) return { rows: [], errors: [{ line: 0, message: `Up to ${MAX_ROWS} students per file.` }], columns: Object.keys(col) };
  const byEmail = new Map();
  for (let r = 1; r < table.length; r++) {
    const line = r + 1;
    const get = (f) => (col[f] === undefined ? '' : String(table[r][col[f]] ?? '').trim());
    const email = get('email').toLowerCase();
    if (!EMAIL_RE.test(email)) { errors.push({ line, message: `"${email.slice(0, 60) || '(empty)'}" is not an email address.` }); continue; }
    const cgpaText = get('cgpa');
    let cgpa = null;
    if (cgpaText) {
      cgpa = Number(cgpaText.replace(',', '.'));
      if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) { errors.push({ line, message: `CGPA "${cgpaText.slice(0, 20)}" must be a number from 0 to 10.` }); continue; }
      cgpa = Math.round(cgpa * 100) / 100;
    }
    byEmail.set(email, {
      email,
      name: get('name').slice(0, 120),
      enrollmentNo: get('enrollmentNo').slice(0, 60),
      branch: get('branch').slice(0, 80),
      batch: get('batch').slice(0, 20),
      cgpa,
    });
  }
  return { rows: [...byEmail.values()], errors, columns: Object.keys(col) };
}

const avg = (xs) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
export const sessionPct = (s) => {
  const v = s.section && SECTIONS[s.section] ? s[SECTIONS[s.section]] : s.overallPct;
  return typeof v === 'number' ? v : null;
};

/** Merges roster rows, student accounts, finished sessions and counting flags into one row per student. */
export function buildStudents({ roster, users, sessions, flagsBySession }) {
  const byEmail = new Map();
  for (const r of roster) byEmail.set(r.email, { roster: r, user: null });
  for (const u of users) {
    const key = String(u.email ?? '').toLowerCase() || `id:${u._id}`;
    const hit = byEmail.get(key) ?? { roster: null, user: null };
    hit.user = u;
    byEmail.set(key, hit);
  }
  const sessionsByUser = new Map();
  for (const s of sessions) {
    const k = String(s.userId);
    if (!sessionsByUser.has(k)) sessionsByUser.set(k, []);
    sessionsByUser.get(k).push(s);
  }
  return [...byEmail.values()].map(({ roster: r, user: u }) => {
    const mine = u ? sessionsByUser.get(String(u._id)) ?? [] : [];
    const finished = mine.filter((s) => FINISHED.includes(s.status));
    const sections = {};
    for (const s of finished) {
      const key = s.section ?? 'full';
      const pct = sessionPct(s);
      if (typeof pct !== 'number') continue;
      sections[key] = Math.max(sections[key] ?? 0, Math.round(pct));
    }
    const best = Object.values(sections);
    const last = mine.reduce((m, s) => { const t = s.endedAt ?? s.startedAt ?? s.createdAt; return t && (!m || t > m) ? t : m; }, null);
    return {
      id: u ? String(u._id) : null,
      rosterId: r ? String(r._id) : null,
      name: r?.name || u?.displayName || '',
      email: r?.email ?? u?.email ?? '',
      enrollmentNo: r?.enrollmentNo || u?.enrollmentNo || '',
      branch: r?.branch || u?.department || '',
      batch: r?.batch || '',
      cgpa: typeof r?.cgpa === 'number' ? r.cgpa : null,
      joined: Boolean(u),
      attempts: finished.length,
      sections,
      average: avg(best),
      flags: finished.reduce((n, s) => n + (flagsBySession.get(String(s._id)) ?? 0), 0),
      lastActivity: last,
    };
  });
}

/** Filters students by branch, batch, CGPA range, status and a name/email/enrollment search. */
export function filterStudents(students, q = {}) {
  const min = q.minCgpa === undefined || q.minCgpa === '' ? null : Number(q.minCgpa);
  const max = q.maxCgpa === undefined || q.maxCgpa === '' ? null : Number(q.maxCgpa);
  const branches = [q.branch].flat().filter(Boolean).map(String);
  const text = String(q.q ?? '').trim().toLowerCase();
  return students.filter((s) => {
    if (branches.length && !branches.includes(s.branch)) return false;
    if (q.batch && s.batch !== String(q.batch)) return false;
    if (Number.isFinite(min) && min !== null && !(s.cgpa !== null && s.cgpa >= min)) return false;
    if (Number.isFinite(max) && max !== null && !(s.cgpa !== null && s.cgpa <= max)) return false;
    if (q.status === 'joined' && !s.joined) return false;
    if (q.status === 'not_joined' && s.joined) return false;
    if (q.status === 'attempted' && !s.attempts) return false;
    if (q.status === 'not_attempted' && s.attempts) return false;
    if (text && ![s.name, s.email, s.enrollmentNo].some((v) => String(v).toLowerCase().includes(text))) return false;
    return true;
  });
}

/** Department (branch) averages over a set of students. */
export function departmentSummary(students) {
  const groups = new Map();
  for (const s of students) {
    const k = s.branch || 'Unassigned';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const summarize = (list, branch) => {
    const sectionAvgs = {};
    for (const key of [...Object.keys(SECTIONS), 'full']) {
      const v = avg(list.map((s) => s.sections[key]).filter((x) => typeof x === 'number'));
      if (v !== null) sectionAvgs[key] = v;
    }
    return {
      branch,
      students: list.length,
      joined: list.filter((s) => s.joined).length,
      attempted: list.filter((s) => s.attempts).length,
      averageScore: avg(list.map((s) => s.average).filter((x) => typeof x === 'number')),
      averageCgpa: avg(list.map((s) => s.cgpa).filter((x) => typeof x === 'number')),
      sections: sectionAvgs,
    };
  };
  return {
    departments: [...groups.entries()].map(([b, list]) => summarize(list, b)).sort((a, b) => b.students - a.students || a.branch.localeCompare(b.branch)),
    overall: summarize(students, 'All'),
  };
}
