import { apiGet, apiPost } from './api';

export interface CodeQuestion { id: string; title: string; topic: string; round: string; students: number; lastSubmittedAt: string; reviewed: { confirmed?: number; cleared?: number } }
export interface PairSide { submissionId: string; sessionId: string; userId?: string; name: string; email: string; branch: string; language: string; passed: number | null; total: number | null; submittedAt: string }
export type MatchLevel = 'high' | 'medium' | 'low';
export interface PairReview { decision: 'confirmed' | 'cleared'; note: string; at: string }
export interface SimilarPair { a: PairSide; b: PairSide; score: number; aPct: number; bPct: number; level: MatchLevel; review: PairReview | null }
export interface Thresholds { report: number; medium: number; high: number }
export interface QuestionCheck { question: { id: string; title: string; topic: string; round: string }; compared: number; tooShort: number; languages: string[]; pairs: SimilarPair[]; thresholds: Thresholds }
export interface PairDetail {
  question: { id: string; title: string }; score: number; aPct: number; bPct: number;
  a: PairSide & { code: string; matchedLines: number[] }; b: PairSide & { code: string; matchedLines: number[] };
  review: PairReview | null;
}

const qs = (o: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as Array<[string, string]>).toString();
  return s ? `?${s}` : '';
};

export const codeChecksApi = {
  questions: (branch?: string) => apiGet<{ questions: CodeQuestion[]; thresholds: Thresholds }>(`/api/admin/code-checks/questions${qs({ branch })}`),
  question: (id: string, branch?: string) => apiGet<QuestionCheck>(`/api/admin/code-checks/questions/${id}${qs({ branch })}`),
  pair: (id: string, a: string, b: string) => apiGet<PairDetail>(`/api/admin/code-checks/questions/${id}/pair${qs({ a, b })}`),
  decide: (id: string, body: { a: string; b: string; decision: 'confirmed' | 'cleared'; note: string; score: number }) =>
    apiPost<{ review: PairReview }>(`/api/admin/code-checks/questions/${id}/pair/decision`, body),
};

export const MATCH: Record<MatchLevel, { label: string; tone: string }> = {
  high: { label: 'High', tone: 'border-signal-red/40 bg-signal-red/10 text-red-200' },
  medium: { label: 'Medium', tone: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber' },
  low: { label: 'Low', tone: 'border-white/15 bg-white/[.04] text-white/55' },
};
