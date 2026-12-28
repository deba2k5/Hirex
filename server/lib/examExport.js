// Results export for a scheduled exam's roster. Answer keys, responses and face data are never part of a roster row.
import { toCsv } from './csv.js';

/** The most rows one export returns. Larger rosters must be narrowed with filters first. */
export const EXPORT_ROW_LIMIT = 20_000;

const STATUS_LABEL = {
  not_started: 'Not started',
  face_gate_pending: 'Face check',
  pending_manual_review: 'Needs approval',
  in_progress: 'Writing',
  abandoned: 'Left, can rejoin',
  submitted: 'Submitted',
  auto_submitted: 'Auto-submitted',
};

/** The same filters as the portal: free-text search over name, email, department and enrollment, and a status list. */
export function filterRoster(roster, { q, status } = {}) {
  const query = String(q ?? '').trim().toLowerCase().slice(0, 200);
  const statuses = new Set(String(status ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  return roster.filter((r) =>
    (!query || [r.name, r.email, r.department, r.enrollmentNo].some((v) => String(v ?? '').toLowerCase().includes(query)))
    && (!statuses.size || statuses.has(r.status)));
}

/** Best score first, then by name, as the portal lists them. */
export const sortRoster = (rows) => [...rows].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || String(a.name).localeCompare(String(b.name)));

export const EXPORT_HEADER = [
  'Name', 'Email', 'Department', 'Enrollment', 'Status', 'Score', 'Max score', 'Percent',
  'Integrity score', 'Integrity flags', 'Started at (UTC)', 'Submitted at (UTC)', 'Exported at (UTC)',
];

export function rosterCsv(rows, exportedAt = new Date()) {
  const at = new Date(exportedAt);
  return toCsv([
    EXPORT_HEADER,
    ...rows.map((r) => [
      r.name, r.email, r.department, r.enrollmentNo, STATUS_LABEL[r.status] ?? r.status,
      r.score, r.maxScore, r.pct, r.integrityScore, r.violations, r.startedAt, r.endedAt, at,
    ]),
  ]);
}

/** An exam title reduced to characters that are safe in a file name and a Content-Disposition header. */
export const safeFileBase = (title) => String(title ?? 'exam').normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'exam';

/** A safe download name: "<title>-results-20261228T1030Z.csv". */
export function exportFileName(title, exportedAt = new Date()) {
  const base = safeFileBase(title);
  const at = new Date(exportedAt).toISOString().replace(/[-:]/g, '').slice(0, 13);
  return `${base}-results-${at}Z.csv`;
}
