import { useEffect, useState } from 'react';
import { Download, Loader, X } from 'lucide-react';
import { billingApi, rupees, type PaymentRow } from '@/lib/billing';

const fmt = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const LABEL: Record<string, [string, string]> = {
  paid: ['Paid', 'text-brand'], pending: ['Pending: not completed', 'text-signal-amber'], failed: ['Failed', 'text-signal-red'],
  partially_refunded: ['Partly refunded', 'text-signal-amber'], refunded: ['Refunded', 'text-ink/75'],
};

/** The candidate's payments: plan, amount, status, Razorpay reference, refunds and a receipt to download. */
export default function BillingHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (open) billingApi.me().then((r) => setRows(r.payments)).catch((e) => setError(e instanceof Error ? e.message : 'Could not load payments.')); }, [open]);
  if (!open) return null;
  const download = async (id: string) => { setBusy(id); setError(''); try { await billingApi.receipt(id); } catch (e) { setError(e instanceof Error ? e.message : 'Could not download the receipt.'); } finally { setBusy(''); } };
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-ink/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="billing-title" onClick={(e) => e.stopPropagation()} className="relative w-full max-w-2xl rounded-2xl border border-[#e4e4ea] bg-white p-6 shadow-[0_40px_90px_-40px_rgba(11,11,15,.45)] sm:p-8">
        <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-ink/70 hover:text-ink"><X className="h-5 w-5" /></button>
        <h2 id="billing-title" className="font-display text-[1.9rem] font-light leading-tight text-ink">Payments and receipts</h2>
        {error && <p role="alert" className="mt-4 text-[.85rem] text-[#9b1226]">{error}</p>}
        {!rows ? <p className="mt-6 flex items-center gap-2 text-ink/70"><Loader className="h-4 w-4 animate-spin" /> Loading…</p> : rows.length === 0 ? (
          <p className="mt-4 text-[.9rem] text-ink/65">No payments yet. When you buy Pro, your receipts appear here.</p>
        ) : (
          <ul className="mt-5 space-y-3">
            {rows.map((p) => {
              const [label, cls] = LABEL[p.displayStatus ?? p.status] ?? [p.status, 'text-ink/70'];
              return (
                <li key={p.id} className="rounded-xl border border-[#e4e4ea] bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[.95rem] text-ink">{p.planName} · {rupees(p.amount)} <span className="text-[.75rem] text-ink/65">{p.currency}</span></p>
                      <p className={`text-[.82rem] ${cls}`}>{label}{p.displayStatus === 'failed' && p.lastError ? `: ${p.lastError}` : ''}</p>
                      <p className="sx-mono mt-1 text-[.72rem] text-ink/65">{fmt(p.paidAt ?? p.createdAt)}{p.paymentId ? ` · Razorpay ${p.paymentId}` : ''}{p.receiptNo ? ` · ${p.receiptNo}` : ''}</p>
                      {(p.refunds ?? []).map((r) => <p key={r.refundId} className="text-[.78rem] text-ink/75">Refund {rupees(r.amount)} · {r.status === 'processed' ? 'completed' : r.status === 'failed' ? 'failed' : 'in progress'} · {fmt(r.at)}</p>)}
                    </div>
                    {p.receiptNo && <button onClick={() => void download(p.id)} disabled={busy === p.id} className="lx-btn-glass inline-flex h-9 items-center gap-2 rounded-full px-4 text-[.78rem] disabled:opacity-50">{busy === p.id ? <Loader className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />} Receipt</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
