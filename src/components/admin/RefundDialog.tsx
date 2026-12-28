import { useState } from 'react';
import { Loader, X } from 'lucide-react';
import { billingApi, rupees, type PaymentRow } from '@/lib/billing';

/** Refund all or part of a payment. One key per dialog, so a double click refunds once. */
export default function RefundDialog({ payment, onClose }: { payment: PaymentRow; onClose: (changed: boolean) => void }) {
  const left = payment.amount - (payment.refundedAmount ?? 0);
  const [amount, setAmount] = useState(String(left / 100));
  const [reason, setReason] = useState('');
  const [revoke, setRevoke] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const submit = async () => {
    setBusy(true); setError('');
    try {
      await billingApi.refund(payment.id, { amount: Math.round(Number(amount) * 100), reason, revokeAccess: revoke, idempotencyKey: key });
      onClose(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'The refund failed.'); setBusy(false); }
  };
  const field = 'mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.88rem] text-ivory outline-none focus:border-volt/50';
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/70 p-4" onClick={() => onClose(false)}>
      <form role="dialog" aria-modal="true" aria-labelledby="refund-title" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void submit(); }} className="relative w-full max-w-md rounded-3xl border border-white/10 bg-ink-900 p-6">
        <button type="button" onClick={() => onClose(false)} aria-label="Close" className="absolute right-4 top-4 text-white/60 hover:text-ivory"><X className="h-4 w-4" /></button>
        <h2 id="refund-title" className="text-xl text-ivory">Refund {payment.planName}</h2>
        <p className="mt-1 text-[.8rem] text-white/60">{payment.email} · paid {rupees(payment.amount)} · refundable {rupees(left)}. Razorpay confirms the refund before it is recorded; the payment record is kept.</p>
        <label className="mt-4 block text-[.75rem] text-white/60">Amount (₹)<input type="number" min={1} max={left / 100} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} /></label>
        <label className="mt-3 block text-[.75rem] text-white/60">Reason (kept in the audit log)<input value={reason} onChange={(e) => setReason(e.target.value)} className={field} /></label>
        {payment.planId.startsWith('pro_') && <label className="mt-3 flex items-start gap-2 text-[.84rem] text-white/75"><input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} className="mt-1 h-4 w-4 accent-[#c8ff2e]" /> Also take back the Pro time this refund paid for</label>}
        {error && <p role="alert" className="mt-3 text-[.8rem] text-red-200">{error}</p>}
        <button type="submit" disabled={busy || reason.trim().length < 5 || !(Number(amount) >= 1)} className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-signal-red text-[.82rem] font-semibold text-ink-950 disabled:opacity-40">{busy && <Loader className="h-4 w-4 animate-spin" />} Refund {Number(amount) >= 1 ? `₹${Number(amount)}` : ''}</button>
      </form>
    </div>
  );
}
