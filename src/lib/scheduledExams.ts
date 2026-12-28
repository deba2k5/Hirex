import { apiDelete, apiDownload, apiGet, apiPost, apiPut } from './api';

export type PaperQuestionType = 'mcq' | 'short' | 'descriptive';

export interface PaperQuestion {
  key?: string;
  id?: string;
  type: PaperQuestionType;
  prompt: string;
  options: string[];
  answer: string;
  answerSource: 'paper' | 'ai' | 'admin' | 'missing';
  points: number;
  section: string | null;
  explanation: string | null;
}

export const EXAM_TYPES: Array<{ key: string; label: string; hint: string }> = [
  { key: 'aptitude', label: 'Aptitude', hint: 'Quantitative, logical and verbal reasoning' },
  { key: 'technical', label: 'Technical', hint: 'CS fundamentals, DBMS, OS, networks, OOP' },
  { key: 'coding', label: 'Coding (written)', hint: 'Write or trace code, explain algorithms' },
  { key: 'english', label: 'English', hint: 'Grammar, comprehension, vocabulary' },
  { key: 'ai_literacy', label: 'AI Literacy', hint: 'GenAI, LLMs, prompting, responsible AI' },
  { key: 'general', label: 'General', hint: 'Any subject' },
  { key: 'mixed', label: 'Mixed', hint: 'Several sections in one paper' },
];

export interface ParsedPaper {
  title: string | null;
  durationMin: number | null;
  questions: PaperQuestion[];
  engine: 'ai' | 'rules';
  warnings: string[];
  source: { fileName: string; chars: number };
}

export type ExamPhase = 'draft' | 'upcoming' | 'live' | 'ended' | 'cancelled';

export interface ScheduledExam {
  id: string;
  title: string;
  examType: string;
  examTypeLabel: string;
  status: 'draft' | 'published' | 'cancelled';
  phase: ExamPhase;
  startAt: string;
  endAt: string;
  durationMin: number;
  timezone: string;
  notes: string;
  shuffle: boolean;
  lateEntryMin: number;
  questionCount: number;
  totalPoints: number;
  audience: { mode: 'all' | 'selected'; userIds: string[] };
  reminder: { enabled: boolean; minutesBefore: number; recipients: 'assigned' | 'all' | 'custom'; userIds: string[]; extraEmails: string[] };
  announce: boolean;
  source: { fileName: string; chars: number | null; engine?: string } | null;
  mail: { announcedAt: string | null; announceCount: number; reminderQueuedAt: string | null; reminderCount: number };
  createdAt: string;
  publishedAt: string | null;
  assigned?: number;
  started?: number;
  submitted?: number;
  averagePct?: number | null;
}

export interface RosterRow {
  userId: string;
  name: string;
  email: string;
  department: string;
  enrollmentNo: string;
  sessionId: string | null;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  score: number | null;
  maxScore: number | null;
  pct: number | null;
  violations: number;
  integrityScore?: number | null;
}

export interface MailLogRow {
  id: string;
  to: string;
  name?: string | null;
  kind: string;
  status: string;
  error: string | null;
  attempts?: number;
  createdAt: string;
  sentAt: string | null;
  subject?: string;
}

export interface ExamDetail {
  exam: ScheduledExam;
  questions: PaperQuestion[];
  locked: boolean;
  roster: RosterRow[];
  mailStats: Record<string, Record<string, number>>;
  mailLog: MailLogRow[];
  mailConfigured: boolean;
  serverNow: string;
}

export interface ExamInput {
  title: string;
  examType: string;
  startAt: string;
  durationMin: number;
  timezone: string;
  notes: string;
  shuffle: boolean;
  lateEntryMin: number;
  audience: { mode: 'all' | 'selected'; userIds: string[] };
  reminder: { enabled: boolean; minutesBefore: number; recipients: 'assigned' | 'all' | 'custom'; userIds: string[]; extraEmails: string[] };
  announce: boolean;
  questions?: PaperQuestion[];
  source?: { fileName: string; chars: number; engine: string } | null;
  publish?: boolean;
}

export interface MailStatus {
  provider: 'smtp' | 'resend' | 'none';
  configured: boolean;
  from: string | null;
  counts: Record<string, number>;
  recent: MailLogRow[];
  upcomingReminders: Array<{ examId: string; title: string; startAt: string; remindAt: string; queued: boolean }>;
  lastTickAt: string | null;
}

export interface Accommodation { userId: string; extraMinutes: number; breakMinutes: number; assistiveTech: boolean; note: string; updatedAt?: string | null }

export interface CandidateExam {
  id: string;
  title: string;
  examType: string;
  examTypeLabel: string;
  startAt: string;
  endAt: string;
  durationMin: number;
  notes: string;
  questionCount: number;
  totalPoints: number;
  phase: ExamPhase;
  joinBy: string | null;
  /** this candidate's own end time (later than endAt with an accommodation) */
  myEndAt?: string;
  accommodation?: { extraMinutes: number; breakMinutes: number; assistiveTech: boolean; note: string } | null;
  attempt: { sessionId: string; status: string; pct: number | null; score: number | null; maxScore: number | null; endedAt: string | null } | null;
}

export const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });

export const examsApi = {
  parse: (body: { fileName?: string; fileBase64?: string; contentType?: string; text?: string; examType?: string; clientText?: string }) => apiPost<ParsedPaper>('/api/admin/exams/parse', body),
  list: () => apiGet<{ exams: ScheduledExam[]; candidateCount: number; serverNow: string }>('/api/admin/exams'),
  get: (id: string) => apiGet<ExamDetail>(`/api/admin/exams/${id}`),
  create: (body: ExamInput) => apiPost<{ exam: ScheduledExam; published: boolean; problems?: string[]; mail?: { queued: number; sent: number; failed: number } }>('/api/admin/exams', body),
  update: (id: string, body: Partial<ExamInput>) => apiPut<{ exam: ScheduledExam }>(`/api/admin/exams/${id}`, body),
  publish: (id: string) => apiPost<{ exam: ScheduledExam; mail: { queued: number; sent: number; failed: number } | null }>(`/api/admin/exams/${id}/publish`, {}),
  unpublish: (id: string) => apiPost<{ ok: true }>(`/api/admin/exams/${id}/unpublish`, {}),
  cancel: (id: string, notify: boolean) => apiPost<{ ok: true; notified: number }>(`/api/admin/exams/${id}/cancel`, { notify }),
  remove: (id: string) => apiDelete<{ ok: true }>(`/api/admin/exams/${id}`),
  send: (id: string, body: { kind: 'scheduled' | 'reminder'; recipients: 'assigned' | 'all' | 'custom'; userIds?: string[]; extraEmails?: string }) =>
    apiPost<{ queued: number; sent: number; failed: number; configured: boolean }>(`/api/admin/exams/${id}/send`, body),
  mailStatus: () => apiGet<MailStatus>('/api/admin/mail/status'),
  mailTest: (to: string) => apiPost<{ status: string; error: string | null }>('/api/admin/mail/test', { to }),
  accommodations: (id: string) => apiGet<{ accommodations: Accommodation[] }>(`/api/admin/exams/${id}/accommodations`),
  setAccommodation: (id: string, userId: string, body: Omit<Accommodation, 'userId' | 'updatedAt'>) => apiPut<{ accommodation: Accommodation }>(`/api/admin/exams/${id}/accommodations/${userId}`, body),
  removeAccommodation: (id: string, userId: string) => apiDelete<{ ok: true }>(`/api/admin/exams/${id}/accommodations/${userId}`),
  mailRun: () => apiPost<{ summary: { announced: number; reminded: number; sent: number; failed: number; closed: number } }>('/api/admin/mail/run', {}),
  mailRetry: () => apiPost<{ requeued: number; sent: number; failed: number }>('/api/admin/mail/retry', {}),
  mine: () => apiGet<{ exams: CandidateExam[]; serverNow: string }>('/api/scheduled/mine'),
  start: (id: string) => apiPost<{ sessionId: string; resumed: boolean }>(`/api/scheduled/${id}/start`, {}),
  /** Results CSV built on the server, with the same search and status filters as the portal. */
  exportResults: (id: string, filters: { q?: string; status?: string[] } = {}) => {
    const params = new URLSearchParams();
    if (filters.q?.trim()) params.set('q', filters.q.trim());
    if (filters.status?.length) params.set('status', filters.status.join(','));
    const qs = params.toString();
    return apiDownload(`/api/admin/exams/${id}/results.csv${qs ? `?${qs}` : ''}`, 'results.csv');
  },
  /** Calendar file with the exam's latest time, or marked cancelled. */
  calendar: (id: string) => apiDownload(`/api/scheduled/${id}/calendar.ics`, 'exam.ics'),
};

/** "in 2 h 05 m", "in 45 s" */
export function countdown(ms: number): string {
  if (ms <= 0) return 'now';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} m`;
  if (m > 0) return `${m} m ${String(sec).padStart(2, '0')} s`;
  return `${sec} s`;
}

/** value for <input type="datetime-local"> in the browser's own time zone */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
