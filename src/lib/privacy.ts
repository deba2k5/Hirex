import { apiDownload, apiGet, apiPost } from './api';

export type NoticeKey = 'camera' | 'microphone' | 'recording' | 'face_enrollment';
export interface Notice { version: string; title: string; text: string }
export interface ConsentChoice { version: string; choice: 'accepted' | 'declined'; at: string; current: boolean }
export interface DeletionReport { deleted: true; completedAt: string; removed: string[]; retained: Array<{ record: string; reason: string }> }

export const privacyApi = {
  consent: () => apiGet<{ notices: Record<NoticeKey, Notice>; consent: Partial<Record<NoticeKey, ConsentChoice>> }>('/api/privacy/consent'),
  choose: (notice: NoticeKey, version: string, choice: 'accepted' | 'declined') => apiPost<{ notice: NoticeKey; version: string; choice: string; at: string }>('/api/privacy/consent', { notice, version, choice }),
  exportPdf: () => apiDownload('/api/privacy/export.pdf', 'hirex-my-data.pdf'),
  exportData: () => apiDownload('/api/privacy/export', 'hirex-my-data.json'),
  deleteAccount: (password: string) => apiPost<DeletionReport>('/api/privacy/delete', { password }),
};

/** True when every notice has a current "accepted" choice. */
export const allAccepted = (keys: NoticeKey[], consent: Partial<Record<NoticeKey, ConsentChoice>>) =>
  keys.every((k) => consent[k]?.choice === 'accepted' && consent[k]?.current);
