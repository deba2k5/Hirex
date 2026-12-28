import { apiGet, apiPost, apiPut, getToken, setToken } from './api';

export interface Template {
  id: string; name: string; description: string; examType: string; durationMin: number; lateEntryMin: number; shuffle: boolean; notes: string; timezone: string;
  questionCount: number; version: number; status: 'active' | 'archived'; createdAt: string; updatedAt: string; clonedFrom: string | null;
}
export interface BankQuestion { key: string; version: number; type: 'mcq' | 'short' | 'descriptive'; prompt: string; options: string[]; answer: string; points: number; section: string | null; explanation: string | null; archived: boolean; updatedAt: string }
export interface TemplatePreview {
  durationMin: number; lateEntryMin: number; questionCount: number; byType: Record<string, number>; sections: Array<{ section: string; questions: number; points: number }>;
  totalPoints: number; minutesPerQuestion: number | null; warnings: string[];
}
export interface SetupCheck { id: string; label: string; required: boolean; ok: boolean; hint: string }

export const templatesApi = {
  list: (status: 'active' | 'archived' = 'active') => apiGet<{ templates: Template[] }>(`/api/admin/templates?status=${status}`),
  get: (id: string) => apiGet<{ template: Template; preview: TemplatePreview; questions: BankQuestion[] }>(`/api/admin/templates/${id}`),
  fromExam: (examId: string, name: string) => apiPost<{ template: Template }>('/api/admin/templates', { fromExamId: examId, name }),
  update: (id: string, body: Partial<Template> & { questionKeys?: string[] }) => fetchPatch<{ template: Template }>(`/api/admin/templates/${id}`, body),
  clone: (id: string) => apiPost<{ template: Template }>(`/api/admin/templates/${id}/clone`, {}),
  archive: (id: string) => apiPost<{ ok: true }>(`/api/admin/templates/${id}/archive`, {}),
  restore: (id: string) => apiPost<{ ok: true }>(`/api/admin/templates/${id}/restore`, {}),
  schedule: (id: string, body: { title: string; startAt: string; timezone: string }) => apiPost<{ examId: string; questionCount: number; skipped: number }>(`/api/admin/templates/${id}/schedule`, body),
  editQuestion: (key: string, body: Partial<BankQuestion>) => apiPut<{ question: BankQuestion }>(`/api/admin/templates/questions/${key}`, body),
};

const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '');
async function fetchPatch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken() ?? ''}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.detail || data?.error || `Request failed (${res.status})`);
  return data as T;
}

export const setupApi = {
  status: () => apiGet<{ ready: boolean; checks: SetupCheck[]; demoWorkspaces: number }>('/api/admin/setup'),
};

const RETURN_KEY = 'hirex_return_token';
/** Switches to the demo workspace, keeping the real session to come back to. */
export async function enterDemo(reset = false) {
  const r = await apiPost<{ token: string }>(reset ? '/api/admin/setup/demo/reset' : '/api/admin/setup/demo', {});
  if (!sessionStorage.getItem(RETURN_KEY) && getToken()) sessionStorage.setItem(RETURN_KEY, getToken()!);
  setToken(r.token);
  window.location.reload();
}
export function leaveDemo() {
  const back = sessionStorage.getItem(RETURN_KEY);
  sessionStorage.removeItem(RETURN_KEY);
  if (back) setToken(back);
  window.location.reload();
}
