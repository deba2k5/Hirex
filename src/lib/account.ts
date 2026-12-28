import { apiGet, apiPost, apiPut } from './api';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '');

export interface SsoSettings {
  enabled: boolean; issuer: string; clientId: string; hasClientSecret: boolean; domains: string[]; jitProvisioning: boolean; passwordLogin: 'allowed' | 'disabled';
}

export const accountApi = {
  verifyEmail: (token: string) => apiPost<{ ok: true }>('/api/auth/verify-email', { token }),
  resendVerification: () => apiPost<{ ok: true; alreadyVerified?: boolean }>('/api/auth/resend-verification', {}),
  requestReset: (email: string) => apiPost<{ ok: true; detail: string }>('/api/auth/password-reset/request', { email }),
  confirmReset: (token: string, password: string) => apiPost<{ ok: true }>('/api/auth/password-reset/confirm', { token, password }),
  ssoDiscover: (email: string) => apiGet<{ sso: boolean; institution: string | null; passwordLogin: boolean }>(`/api/auth/sso/discover?email=${encodeURIComponent(email)}`),
  /** Leaves the app for the institution's identity provider. */
  ssoStart: (email: string) => { window.location.assign(`${BASE_URL}/api/auth/sso/start?email=${encodeURIComponent(email)}`); },
  ssoExchange: (code: string) => apiPost<{ token: string; user: { role: string } }>('/api/auth/sso/exchange', { code }),
  ssoSettings: () => apiGet<{ sso: SsoSettings; redirectUri: string }>('/api/org/sso'),
  saveSso: (body: Omit<SsoSettings, 'hasClientSecret'> & { clientSecret?: string }) => apiPut<{ sso: SsoSettings }>('/api/org/sso', body),
};

export const SSO_ERRORS: Record<string, string> = {
  not_configured: 'Your institution has not set up single sign-on. Sign in with your password.',
  provider_unavailable: 'Your institution\'s login service could not be reached. Try again shortly.',
  provider_refused: 'Your institution\'s login was cancelled or refused.',
  expired: 'That sign-in took too long or was already used. Please start again.',
  invalid_token: 'Your institution\'s login could not be verified. Please start again.',
  email_not_verified: 'Your institution\'s login did not confirm your email address.',
  domain_not_allowed: 'That email domain is not set up for your institution.',
  account_conflict: 'This email belongs to an account that cannot be linked to your institution. Contact your placement cell.',
  not_provisioned: 'You do not have a recruiter login yet. Ask your placement cell to add you.',
  account_removed: 'Your recruiter login was removed. Ask your placement cell to add you again.',
  seats_full: 'Your institution has used all of its recruiter logins.',
  licence_expired: 'Your institution\'s Hirex licence has expired.',
  rate_limited: 'Too many attempts. Try again in a few minutes.',
};

export interface AccountLink { key: 'verify' | 'reset' | 'sso_code' | 'sso_error'; value: string }
/** The link parameters the app handles on load: ?verify=, ?reset=, ?sso_code=, ?sso_error=. */
export function accountLinkParams(search = window.location.search): AccountLink | null {
  const p = new URLSearchParams(search);
  for (const key of ['verify', 'reset', 'sso_code', 'sso_error'] as const) {
    const value = p.get(key);
    if (value) return { key, value };
  }
  return null;
}
