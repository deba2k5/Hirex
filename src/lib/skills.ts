import { apiGet } from './api';
import type { Filters } from './placement';

export type SkillLevel = 'strong' | 'developing' | 'gap';
export interface SkillTopic {
  key: string; section: string; sectionLabel: string; topic: string; pct: number; questions: number; level: SkillLevel;
  cohortPct: number | null; delta: number | null;
  subtopics: Array<{ name: string; pct: number | null; questions: number }>;
}
export interface SkillGap extends SkillTopic { practice: string | null; focus: string[] }
export interface SkillReport {
  topics: SkillTopic[]; gaps: SkillGap[]; strengths: SkillTopic[];
  cohort: string | null; sessions: number; minQuestions: number; minCohort: number;
}
export interface CohortGaps {
  topics: Array<{ key: string; section: string; topic: string; overall: { pct: number; students: number }; departments: Record<string, { pct: number; students: number }>; level: SkillLevel }>;
  departments: string[]; students: number; minCohort: number;
}

export const skillsApi = {
  mine: () => apiGet<{ report: SkillReport }>('/api/skills/me'),
  student: (id: string) => apiGet<{ student: { id: string; name: string; email: string }; report: SkillReport }>(`/api/placement/students/${id}/skill-gap`),
  cohort: (f: Filters) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([k, v]) => k !== 'sort' && v !== undefined && v !== '') as Array<[string, string]>).toString();
    return apiGet<CohortGaps>(`/api/placement/skill-gaps${qs ? `?${qs}` : ''}`);
  },
};

export const LEVEL: Record<SkillLevel, { label: string; tone: string }> = {
  strong: { label: 'Strong', tone: 'border-brand/40 bg-brand/10 text-brand' },
  developing: { label: 'Developing', tone: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber' },
  gap: { label: 'Gap', tone: 'border-signal-red/40 bg-signal-red/10 text-red-800' },
};
export const SECTION_TITLE: Record<string, string> = {
  english: 'English', aptitude: 'Aptitude', ai_technical: 'AI & Technical', coding1: 'Coding I', coding2: 'Coding II', technical_interview: 'Technical interview', scheduled: 'Scheduled exams',
};
