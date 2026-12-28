import { apiDelete, apiGet, apiPost } from './api';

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
