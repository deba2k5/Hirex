import { apiDelete, apiGet, apiPost, apiPut } from './api';

export interface PlacementStudent {
  id: string | null; rosterId: string | null; name: string; email: string; enrollmentNo: string;
  branch: string; batch: string; cgpa: number | null; joined: boolean; attempts: number;
  sections: Record<string, number>; average: number | null; flags: number; lastActivity: string | null;
}
export interface DepartmentRow {
  branch: string; students: number; joined: number; attempted: number;
  averageScore: number | null; averageCgpa: number | null; sections: Record<string, number>;
}
export interface Dashboard {
  total: number; matched: number; students: PlacementStudent[]; departments: DepartmentRow[]; overall: DepartmentRow;
  options: { branches: string[]; batches: string[]; sections: string[] };
}
export interface ImportResult {
  applied: boolean;
  summary: { rows: number; added: number; updated: number; joined: number; skipped: number };
  errors: Array<{ line: number; message: string }>;
  columns: string[];
  preview?: Array<{ email: string; name: string; enrollmentNo: string; branch: string; batch: string; cgpa: number | null }>;
}
export interface Filters { branch?: string; batch?: string; minCgpa?: string; maxCgpa?: string; status?: string; q?: string; sort?: string }

export const SECTION_NAMES: Record<string, string> = {
  english: 'English', aptitude: 'Aptitude', ai_technical: 'AI & Tech', coding1: 'Coding I', coding2: 'Coding II', technical_interview: 'Interview', full: 'Full test',
};

export const placementApi = {
  dashboard: (f: Filters) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== undefined && v !== '') as Array<[string, string]>).toString();
    return apiGet<Dashboard>(`/api/placement/dashboard${qs ? `?${qs}` : ''}`);
  },
  importCsv: (csv: string, apply: boolean) => apiPost<ImportResult>('/api/placement/import', { csv, apply }),
  remove: (rosterId: string) => apiDelete<{ ok: true }>(`/api/placement/roster/${rosterId}`),
};

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // neutralise spreadsheet formulas, then quote
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The filtered students as CSV, with one column per section's best score. */
export function studentsCsv(students: PlacementStudent[], sections: string[]): string {
  const cols = [...sections, 'full'];
  const head = ['Name', 'Email', 'Enrollment no', 'Branch', 'Batch', 'CGPA', 'Joined', 'Attempts', 'Average %', ...cols.map((k) => `${SECTION_NAMES[k] ?? k} %`), 'Flags'];
  const rows = students.map((s) => [s.name, s.email, s.enrollmentNo, s.branch, s.batch, s.cgpa, s.joined ? 'yes' : 'no', s.attempts, s.average, ...cols.map((k) => s.sections[k] ?? ''), s.flags]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export type StageInput = { kind: 'exam'; examId: string; cutoff: number } | { kind: 'section'; section: string; cutoff: number };
export interface DriveInput {
  company: string; role: string; ctc: string; location: string; notes: string; deadline: string | null;
  eligibility: { branches: string[]; batches: string[]; minCgpa: number | null };
  stages: StageInput[];
}
export type DriveStatus = 'shortlisted' | 'pending' | 'not_shortlisted' | 'not_joined';
export interface DriveCounts { eligible: number; shortlisted: number; pending: number; not_shortlisted: number; not_joined: number }
export interface Drive extends Omit<DriveInput, 'stages'> {
  id: string;
  stages: Array<StageInput & { label: string; examId?: string; section?: string }>;
  status: 'open' | 'published';
  published: { at: string; count: number } | null;
  createdAt: string;
  counts: DriveCounts | null;
}
export interface DriveCandidate extends PlacementStudent {
  stages: Array<{ pct: number | null; result: 'pass' | 'fail' | 'pending' }>;
  auto: DriveStatus;
  decision: { decision: 'include' | 'exclude'; note: string; at: string } | null;
  status: DriveStatus;
  driveScore: number | null;
}

export const drivesApi = {
  list: () => apiGet<{ drives: Drive[]; sections: string[] }>('/api/placement/drives'),
  get: (id: string) => apiGet<{ drive: Drive; candidates: DriveCandidate[]; publishedEmails: string[] }>(`/api/placement/drives/${id}`),
  create: (d: DriveInput) => apiPost<{ drive: Drive }>('/api/placement/drives', d),
  update: (id: string, d: DriveInput) => apiPut<{ drive: Drive }>(`/api/placement/drives/${id}`, d),
  remove: (id: string) => apiDelete<{ ok: true }>(`/api/placement/drives/${id}`),
  decide: (id: string, email: string, decision: 'include' | 'exclude' | null, note: string) =>
    apiPost<{ candidate: DriveCandidate; counts: DriveCounts }>(`/api/placement/drives/${id}/decisions`, { email, decision, note }),
  publish: (id: string) => apiPost<{ published: { at: string; count: number } }>(`/api/placement/drives/${id}/publish`),
  reopen: (id: string) => apiPost<{ ok: true }>(`/api/placement/drives/${id}/reopen`),
};

export const DRIVE_STATUS: Record<DriveStatus, { label: string; tone: string }> = {
  shortlisted: { label: 'Shortlisted', tone: 'border-volt/40 bg-volt/10 text-volt' },
  pending: { label: 'Pending', tone: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber' },
  not_shortlisted: { label: 'Not shortlisted', tone: 'border-white/15 bg-white/[.04] text-white/55' },
  not_joined: { label: 'Not joined', tone: 'border-white/10 bg-transparent text-white/40' },
};

/** The drive's candidates as CSV: stage scores, status and any recruiter decision. */
export function driveCsv(drive: Drive, rows: DriveCandidate[]): string {
  const head = ['Name', 'Email', 'Enrollment no', 'Branch', 'Batch', 'CGPA', ...drive.stages.map((s) => `${s.label} % (cutoff ${s.cutoff})`), 'Drive score', 'Status', 'Recruiter decision', 'Reason'];
  const body = rows.map((r) => [r.name, r.email, r.enrollmentNo, r.branch, r.batch, r.cgpa, ...r.stages.map((s) => s.pct ?? ''), r.driveScore, DRIVE_STATUS[r.status].label, r.decision?.decision ?? '', r.decision?.note ?? '']);
  return [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n');
}
