import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Loader, RefreshCw } from 'lucide-react';
import { billingApi, rupees, type AdminBilling } from '@/lib/billing';
import { CopyButton } from './ExamScheduler';
import RefundDialog from './RefundDialog';
import type { PaymentRow } from '@/lib/billing';

const fmt = (v: string | null) => (v ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const STATUS: Record<string, [string, string]> = {
  paid: ['Paid', 'text-volt'], created: ['Started', 'text-signal-amber'], failed: ['Failed', 'text-signal-red'],
  partially_refunded: ['Partly refunded', 'text-signal-amber'], refunded: ['Refunded', 'text-white/70'],
};

export default function PaymentsPanel() {
  const [data, setData] = useState<AdminBilling | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refunding, setRefunding] = useState<PaymentRow | null>(null);
  const [rowBusy, setRowBusy] = useState('');
  const webhookUrl = `${window.location.origin}/api/billing/webhook`;

  const load = useCallback(async () => {
    setBusy(true);
    try { setData(await billingApi.admin()); setError(''); } catch (err) { setError(err instanceof Error ? err.message : 'Could not load payments.'); } finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30_000); return () => window.clearInterval(t); }, [load]);

  if (!data) return <div className="mt-10 flex justify-center text-white/45">{error ? <p className="text-red-200">{error}</p> : <Loader className="h-5 w-5 animate-spin" />}</div>;
  const { config: c, summary: s, payments } = data;

  const kpis: Array<[string, string, string]> = [
    ['Revenue', rupees(s.revenue), s.refunded ? `after ${rupees(s.refunded)} refunded` : 'all paid orders'],
    ['Paid orders', String(s.paid), 'verified with Razorpay'],
    ['Active Pro', String(s.activePro), 'students right now'],
    ['Unfinished', String(s.pending), 'checkouts not completed'],
  ];
  const checks: Array<[boolean, string, string]> = [
    [c.enabled, 'Razorpay keys', c.enabled ? `${c.live ? 'Live' : 'Test'} mode · ${c.keyId}` : 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET'],
    [c.webhook, 'Webhook', c.webhook ? 'Signed webhooks accepted' : 'Optional: add a webhook so payments settle even if the student closes the tab'],
    [true, 'Free trial', `New accounts: one attempt at each section, then Pro to retake. Older accounts: ${c.enforce ? 'one completed attempt per section' : 'free retakes (set BILLING_ENFORCE=on to limit them too)'}`],
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg text-ivory"><CreditCard className="h-5 w-5 text-volt" /> Razorpay</h2>
            <button onClick={() => void load()} aria-label="Refresh" className="grid h-10 w-10 place-items-center rounded-full text-white/50 hover:bg-white/5 hover:text-ivory">{busy ? <Loader className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}</button>
          </div>
          <ul className="mt-4 space-y-3">
            {checks.map(([ok, label, text]) => (
              <li key={label} className="flex items-start gap-3 text-[.86rem]">
                {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-volt" /> : <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-signal-amber" />}
                <span><span className="text-ivory">{label}</span><span className="block text-white/50">{text}</span></span>
              </li>
            ))}
          </ul>
          {!c.webhook && (
            <div className="mt-5 rounded-xl border border-white/10 bg-ink-950/60 p-4 text-[.8rem] text-white/55">
              <p>Razorpay Dashboard → Webhooks → Add: this URL, events <span className="text-ivory">payment.captured, order.paid, payment.failed</span>, then set <span className="sx-mono text-ivory">RAZORPAY_WEBHOOK_SECRET</span> to the secret you chose.</p>
              <div className="mt-3 flex items-center gap-2"><code className="sx-mono flex-1 truncate rounded-lg bg-black/40 px-3 py-2 text-[.75rem] text-ivory">{webhookUrl}</code><CopyButton text={webhookUrl} /></div>
            </div>
          )}
        </section>
        <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[.08] bg-white/[.08]">
          {kpis.map(([k, v, sub]) => (
            <div key={k} className="bg-ink-900 p-5">
              <p className="sx-mono text-[.66rem] uppercase tracking-[.14em] text-white/40">{k}</p>
              <p className="mt-2 text-[2rem] font-semibold leading-none tracking-tight text-ivory">{v}</p>
              <p className="mt-2 text-[.76rem] text-white/40">{sub}</p>
            </div>
          ))}
        </section>
      </div>

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70">
        <h3 className="border-b border-white/[.06] px-6 py-4 text-ivory">Recent payments</h3>
        {payments.length === 0 ? (
          <p className="px-6 py-10 text-center text-[.9rem] text-white/45">No payments yet. Students see a “Go Pro” button on their dashboard.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[.84rem]">
              <thead className="text-[.72rem] text-white/40"><tr>{['Student', 'Plan', 'Amount', 'Status', 'When', 'Payment', ''].map((h) => <th key={h} className="px-6 py-3 font-normal">{h}</th>)}</tr></thead>
              <tbody>
                {payments.map((p) => {
                  const [label, cls] = STATUS[p.status] ?? [p.status, 'text-white/50'];
                  return (
                    <tr key={p.id} className="border-t border-white/[.05]">
                      <td className="px-6 py-3"><span className="text-ivory">{p.name || '—'}</span><span className="block text-[.74rem] text-white/40">{p.email}</span></td>
                      <td className="px-6 py-3 text-white/70">{p.planName}</td>
                      <td className="px-6 py-3 text-ivory">{rupees(p.amount)}</td>
                      <td className={`px-6 py-3 ${cls}`}>{label}{p.lastError && p.status !== 'paid' && <span className="block text-[.72rem] text-white/40">{p.lastError}</span>}</td>
                      <td className="px-6 py-3 text-white/55">{fmt(p.paidAt ?? p.createdAt)}</td>
                      <td className="sx-mono px-6 py-3 text-[.72rem] text-white/55">{p.paymentId ?? p.orderId}{p.method ? ` · ${p.method}` : ''}{p.refundedAmount ? <span className="block">refunded {rupees(p.refundedAmount)}</span> : null}</td>
                      <td className="px-6 py-3 text-right">
                        {['paid', 'partially_refunded'].includes(p.status) && <button onClick={() => setRefunding(p)} className="rounded-full border border-signal-red/40 px-3 py-1 text-[.72rem] text-signal-red hover:bg-signal-red/10">Refund</button>}
                        {(p.refunds?.length ?? 0) > 0 && <button onClick={() => { setRowBusy(p.id); void billingApi.reconcile(p.id).finally(() => { setRowBusy(''); void load(); }); }} disabled={rowBusy === p.id} className="ml-2 rounded-full border border-white/15 px-3 py-1 text-[.72rem] text-white/70 hover:text-ivory disabled:opacity-50">Sync</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {refunding && <RefundDialog payment={refunding} onClose={(changed) => { setRefunding(null); if (changed) void load(); }} />}
    </div>
  );
}
