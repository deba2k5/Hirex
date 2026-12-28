import { apiDelete, apiDownload, apiGet, apiPost } from '@/lib/api';

export interface Plan { id: string; name: string; amount: number; days: number; blurb: string; best: boolean }
export interface EnterprisePlan { id: string; name: string; amount: number; days: number; recruiters: number; students: number; best: boolean }
export interface PlansResponse { enabled: boolean; live: boolean; enforce: boolean; currency: string; plans: Plan[]; perks: string[]; enterprise: EnterprisePlan[]; enterprisePerks: string[] }
export interface OrgInfo {
  id: string; name: string; plan: string; planName: string; validUntil: string; active: boolean; joinCode: string; createdAt: string;
  seats: { recruiters: number; students: number }; usage: { recruiters: number; students: number } | null;
  contact: { name: string; email: string; phone: string } | null;
}
export interface OrgResponse {
  platform: boolean; orgs?: OrgInfo[]; org?: OrgInfo; me?: string;
  recruiters?: Array<{ id: string; name: string; email: string; createdAt: string }>;
  payments?: Array<{ id: string; planId: string; amount: number; paidAt: string; paymentId: string }>;
}
export interface ProStatus { active: boolean; until: string | null; plan: string | null }
export interface TrialStatus { attemptsPerSection: number; usedSections: string[] }
export interface PaymentRow {
  id: string; planId: string; planName: string; amount: number; currency: string; status: 'created' | 'paid' | 'failed' | 'partially_refunded' | 'refunded';
  displayStatus?: 'pending' | 'failed' | 'paid' | 'partially_refunded' | 'refunded'; refundedAmount?: number; receiptNo?: string | null;
  refunds?: Array<{ refundId: string; amount: number; status: 'pending' | 'processed' | 'failed'; at: string }>;
  orderId: string; paymentId: string | null; method: string | null; createdAt: string; paidAt: string | null;
  name?: string | null; email?: string | null; lastError?: string | null;
}
export interface AdminBilling {
  config: { enabled: boolean; live: boolean; webhook: boolean; enforce: boolean; keyId: string | null };
  summary: { revenue: number; refunded?: number; paid: number; pending: number; activePro: number; activeOrgs: number };
  payments: PaymentRow[];
}

export const billingApi = {
  plans: () => apiGet<PlansResponse>('/api/billing/plans'),
  me: () => apiGet<{ pro: ProStatus; trial: TrialStatus | null; payments: PaymentRow[] }>('/api/billing/me'),
  admin: () => apiGet<AdminBilling>('/api/admin/billing'),
  org: () => apiGet<OrgResponse>('/api/org'),
  addRecruiter: (b: { name: string; email: string; password: string }) => apiPost<{ id: string }>('/api/org/recruiters', b),
  removeRecruiter: (id: string) => apiDelete<{ ok: true }>(`/api/org/recruiters/${id}`),
  rotateCode: () => apiPost<{ joinCode: string }>('/api/org/join-code', {}),
  join: (code: string) => apiPost<{ ok: true; institution: string; pro: ProStatus }>('/api/org/join', { code }),
  receipt: (paymentId: string) => apiDownload(`/api/billing/receipts/${paymentId}`, 'hirex-receipt.html'),
  refund: (paymentId: string, body: { amount?: number; reason: string; revokeAccess: boolean; idempotencyKey: string }) =>
    apiPost<{ ok: true; paymentStatus: string; refundedAmount: number }>(`/api/admin/billing/payments/${paymentId}/refund`, body),
  reconcile: (paymentId: string) => apiPost<{ changed: number }>(`/api/admin/billing/payments/${paymentId}/reconcile`, {}),
};

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayInstance { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void }
declare global { interface Window { Razorpay?: new (opts: Record<string, unknown>) => RazorpayInstance } }

let loader: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loader ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loader = null; reject(new Error('Could not load Razorpay. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return loader;
}

interface Order { keyId: string; orderId: string; amount: number; currency: string; planName: string; prefill: { name: string; email: string; contact?: string } }

/** Opens Razorpay Checkout for an order and resolves with the server's verification result. */
async function checkout<T>(order: Order, verifyPath: string): Promise<T> {
  await loadCheckout();
  return new Promise<T>((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: 'Hirex by AIZenera',
      description: order.planName,
      prefill: order.prefill,
      theme: { color: '#1b48e8' },
      handler: async (r: RazorpayResponse) => {
        try { resolve(await apiPost<T>(verifyPath, r)); } catch (err) { reject(err); }
      },
      modal: { ondismiss: () => reject(new Error('dismissed')) },
    });
    rzp.on('payment.failed', (r) => {
      void apiPost('/api/billing/failed', { orderId: order.orderId, reason: r.error?.description || 'Payment failed' }).catch(() => {});
    });
    rzp.open();
  });
}

/** Student: buy a Pro pass. Resolves with the new Pro status once the server has verified the payment. */
export async function buyPlan(planId: string): Promise<ProStatus> {
  const [order] = await Promise.all([apiPost<Order>('/api/billing/orders', { planId }), loadCheckout()]);
  return (await checkout<{ ok: true; pro: ProStatus }>(order, '/api/billing/verify')).pro;
}

export interface InstitutionForm { institution: string; name: string; email: string; phone: string; password: string }
/** Institution: buy (form given) or renew (signed-in recruiter) an Enterprise licence. */
export async function buyEnterprise(planId: string, form?: InstitutionForm): Promise<{ token: string | null; org: OrgInfo }> {
  const [order] = await Promise.all([apiPost<Order>('/api/billing/enterprise/orders', { planId, ...(form ?? {}) }), loadCheckout()]);
  return checkout<{ ok: true; token: string | null; org: OrgInfo }>(order, '/api/billing/enterprise/verify');
}
