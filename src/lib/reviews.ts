import { apiDownload, apiGet, apiPost } from './api';

export interface ReviewRequest {
  id: string;
  sessionId: string;
  questionId: string | null;
  message: string;
  status: 'open' | 'resolved';
  decision: 'upheld' | 'changed' | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  candidate?: { name: string; email: string };
  exam?: string | null;
}

export interface ReviewAnswer {
  questionId: string;
  prompt: string;
  keyPoints: string | null;
  maxScore: number;
  reviewable: boolean;
  answer: string;
  aiScore: number | null;
  aiFeedback: string | null;
  override: { score: number; reason: string; by: string | null; at: string } | null;
  effectiveScore: number;
}

export interface SessionReview {
  session: { id: string; status: string; examTitle: string | null; section: string | null; score: number | null; pct: number | null; reviewedAt: string | null; final: boolean };
  candidate: { id: string; name: string; email: string };
  answers: ReviewAnswer[];
  requests: ReviewRequest[];
}

export interface AuditEvent {
  id: string;
  at: string;
  action: string;
  actor: { id: string | null; role: string | null; label: string | null };
  target: { type: string; id: string | null; label: string | null };
  orgId: string | null;
  requestId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  note: string | null;
}

export const reviewsApi = {
  // candidate
  request: (body: { sessionId: string; questionId?: string | null; message: string }) => apiPost<{ request: ReviewRequest }>('/api/reviews', body),
  mine: (sessionId: string) => apiGet<{ requests: ReviewRequest[] }>(`/api/reviews?sessionId=${encodeURIComponent(sessionId)}`),
  // recruiter
  queue: (status: 'open' | 'resolved' | 'all' = 'open') => apiGet<{ requests: ReviewRequest[]; open: number }>(`/api/admin/reviews?status=${status}`),
  session: (sessionId: string) => apiGet<SessionReview>(`/api/admin/reviews/sessions/${sessionId}`),
  override: (sessionId: string, body: { questionId: string; score: number; reason: string }) =>
    apiPost<{ ok: true; effectiveScore: number; aiScore: number; session: { score: number; maxScore: number; pct: number } }>(`/api/admin/reviews/sessions/${sessionId}/override`, body),
  resolve: (id: string, body: { decision: 'upheld' | 'changed'; note: string }) => apiPost<{ ok: true }>(`/api/admin/reviews/${id}/resolve`, body),
};

export const AUDIT_ACTIONS: Record<string, string> = {
  'exam.create': 'Exam created',
  'exam.update': 'Exam edited',
  'exam.audience_change': 'Exam audience changed',
  'exam.publish': 'Exam published',
  'exam.unpublish': 'Exam unpublished',
  'exam.cancel': 'Exam cancelled',
  'exam.delete': 'Exam deleted',
  'exam.mail_send': 'Exam email sent',
  'recruiter.add': 'Recruiter added',
  'recruiter.remove': 'Recruiter removed',
  'org.join_code_rotate': 'Join code changed',
  'candidate.delete': 'Candidate deleted',
  'candidate.face_reset': 'Candidate face reset',
  'session.face_approve': 'Face check approved',
  'session.delete': 'Attempt deleted',
  'score.override': 'Score changed by a reviewer',
  'review.resolve': 'Review request resolved',
};

export const auditApi = {
  list: (q: { action?: string; from?: string; to?: string; before?: string | null }) => {
    const p = new URLSearchParams();
    if (q.action) p.set('action', q.action);
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    if (q.before) p.set('before', q.before);
    return apiGet<{ events: AuditEvent[]; nextBefore: string | null }>(`/api/admin/audit?${p}`);
  },
  exportCsv: (q: { action?: string; from?: string; to?: string }) => {
    const p = new URLSearchParams();
    if (q.action) p.set('action', q.action);
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    return apiDownload(`/api/admin/audit/export.csv?${p}`, 'hirex-audit.csv');
  },
};
