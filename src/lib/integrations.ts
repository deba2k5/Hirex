import { apiDelete, apiGet, apiPost } from './api';

export interface ApiKey { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
export interface Webhook { id: string; url: string; events: string[]; active: boolean; createdAt: string; rotatedAt: string | null; previousSecretUntil: string | null }
export interface Delivery { id: string; event: string; eventId: string; status: 'pending' | 'retrying' | 'delivered' | 'failed'; attempts: number; lastStatus: number | null; lastError: string | null; createdAt: string; lastAttemptAt: string | null; deliveredAt: string | null }

export const integrationsApi = {
  overview: () => apiGet<{ scopes: Record<string, string>; events: Record<string, string>; keys: ApiKey[]; webhooks: Webhook[] }>('/api/integrations'),
  createKey: (name: string, scopes: string[]) => apiPost<{ key: ApiKey; secret: string }>('/api/integrations/keys', { name, scopes }),
  revokeKey: (id: string) => apiDelete<{ ok: true }>(`/api/integrations/keys/${id}`),
  createWebhook: (url: string, events: string[]) => apiPost<{ webhook: Webhook; secret: string }>('/api/integrations/webhooks', { url, events }),
  rotate: (id: string) => apiPost<{ secret: string; previousSecretUntil: string }>(`/api/integrations/webhooks/${id}/rotate`, {}),
  removeWebhook: (id: string) => apiDelete<{ ok: true }>(`/api/integrations/webhooks/${id}`),
  deliveries: (id: string) => apiGet<{ deliveries: Delivery[] }>(`/api/integrations/webhooks/${id}/deliveries`),
  replay: (id: string, deliveryId: string) => apiPost<{ status: string }>(`/api/integrations/webhooks/${id}/deliveries/${deliveryId}/replay`, {}),
  test: (id: string) => apiPost<{ status: string }>(`/api/integrations/webhooks/${id}/test`, {}),
};

const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '');
export const apiOrigin = () => BASE_URL || window.location.origin;
