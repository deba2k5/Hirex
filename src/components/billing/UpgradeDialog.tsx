import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Building2, Check, Crown, Loader, ShieldCheck, X } from 'lucide-react';
import { billingApi, buyPlan, rupees, type PlansResponse, type ProStatus } from '@/lib/billing';

interface Props {
  open: boolean;
  onClose: () => void;
  reason?: string;
  pro?: ProStatus | null;
  onUpgraded: (pro: ProStatus) => void;
}

const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function UpgradeDialog({ open, onClose, reason, pro, onUpgraded }: Props) {
  const [data, setData] = useState<PlansResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<ProStatus | null>(null);
  const [code, setCode] = useState('');
  const [joined, setJoined] = useState('');
  const join = async () => {
    setBusy('join'); setError('');
    try {
      const r = await billingApi.join(code.trim());
      setJoined(r.institution); setDone(r.pro); onUpgraded(r.pro);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not work.');
    } finally { setBusy(null); }
  };

  useEffect(() => {
    if (!open) return;
    setError(''); setDone(null);
    billingApi.plans().then(setData).catch(() => setError('Could not load the plans.'));
  }, [open]);

  const buy = async (id: string) => {
    setBusy(id); setError('');
    try {
      const p = await buyPlan(id);
      setDone(p); onUpgraded(p);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'dismissed') setError(msg || 'The payment did not go through.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-ink/40 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="upgrade-title" onClick={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="relative w-full max-w-[880px] rounded-2xl border border-[#e4e4ea] bg-white p-6 shadow-[0_40px_90px_-40px_rgba(11,11,15,.45)] sm:p-8">
            <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-ink/65 hover:bg-ink/[.04] hover:text-ink"><X className="h-5 w-5" /></button>

            {done ? (
              <div className="py-10 text-center">
                <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand text-white"><Crown className="h-8 w-8" /></div>
                <h2 id="upgrade-title" className="font-display mt-6 text-[2.2rem] font-light leading-tight text-ink">You're on Hirex <em className="lx-text-gold">Pro.</em></h2>
                <p className="mt-3 text-ink/65">{joined ? `You joined ${joined}. Pro is included until ${fmtDate(done.until)}.` : `Payment confirmed. Pro is active until ${fmtDate(done.until)}.`}</p>
                <button onClick={onClose} className="lx-btn-gold mt-8 inline-flex h-12 items-center rounded-full px-8 text-sm">Back to my assessments</button>
              </div>
            ) : (
              <>
                <p className="inline-flex items-center gap-2 text-[.78rem] font-semibold text-brand"><Crown className="h-4 w-4" /> Hirex Pro</p>
                <h2 id="upgrade-title" className="font-display mt-3 text-[2.1rem] font-light leading-[1.05] text-ink sm:text-[2.6rem]">Practise until you're <em className="lx-text-gold">placement-ready.</em></h2>
                {reason && <p className="mt-3 rounded-xl border border-[#f3dca6] bg-[#fdf0d5] px-4 py-3 text-[.9rem] text-[#7a4b00]">{reason}</p>}
                {pro?.active && <p className="mt-3 text-[.9rem] text-ink/65">Pro is active until {fmtDate(pro.until)}. Buying again adds the time on top.</p>}
                <ul className="mt-5 grid gap-2 sm:grid-cols-3">
                  {(data?.perks ?? []).map((p) => <li key={p} className="flex items-start gap-2 text-[.88rem] text-ink/75"><Check className="mt-0.5 h-4 w-4 flex-none text-brand" />{p}</li>)}
                </ul>

                {!data && !error && <div className="mt-10 flex justify-center text-ink/60"><Loader className="h-5 w-5 animate-spin" /></div>}
                {data && !data.enabled && <p className="mt-8 rounded-xl border border-ink/[.12] p-4 text-ink/70">Payments are not available yet. Please check back soon.</p>}
                {data?.enabled && (
                  <div className="mt-7 grid gap-4 sm:grid-cols-3">
                    {data.plans.map((p) => (
                      <div key={p.id} className={`relative flex flex-col rounded-2xl border p-5 ${p.best ? 'border-brand bg-brand-soft' : 'border-ink/[.12] bg-white'}`}>
                        {p.best && <span className="absolute -top-3 left-5 rounded-full bg-brand px-3 py-1 text-[.7rem] font-semibold text-white">Best value</span>}
                        <h3 className="text-[1.05rem] text-ink">{p.name}</h3>
                        <p className="mt-3 font-display text-[2.4rem] font-light leading-none text-ink">{rupees(p.amount)}</p>
                        <p className="mt-1 text-[.8rem] text-ink/60">{p.days} days · about {rupees(Math.round(p.amount / (p.days / 30)))} a month</p>
                        <p className="mt-3 flex-1 text-[.86rem] text-ink/70">{p.blurb}</p>
                        <button onClick={() => void buy(p.id)} disabled={!!busy}
                          className={`mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-full text-[.85rem] disabled:opacity-50 ${p.best ? 'lx-btn-gold' : 'border border-ink/[.16] text-ink hover:border-ink/30'}`}>
                          {busy === p.id ? <><Loader className="h-4 w-4 animate-spin" /> Opening Razorpay…</> : `Pay ${rupees(p.amount)}`}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <form className="mt-6 flex flex-col gap-3 rounded-2xl border border-ink/[.12] bg-white p-4 sm:flex-row sm:items-center" onSubmit={(e) => { e.preventDefault(); if (code.trim().length >= 6 && !busy) void join(); }}>
                  <span className="flex flex-1 items-center gap-3 text-[.86rem] text-ink/70"><Building2 className="h-5 w-5 flex-none text-brand" /> Your college is on Hirex Enterprise? Enter its code and Pro is included.</span>
                  <input aria-label="Institution code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={12} placeholder="CODE"
                    className="sx-mono h-11 w-full rounded-lg border border-[#dcdce2] bg-white px-4 tracking-[.15em] text-ink outline-none placeholder:text-ink/40 focus:border-brand/60 sm:w-40" />
                  <button disabled={code.trim().length < 6 || !!busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-ink/[.16] px-5 text-[.85rem] text-ink hover:border-ink/30 disabled:opacity-40">
                    {busy === 'join' ? <Loader className="h-4 w-4 animate-spin" /> : 'Join'}
                  </button>
                </form>
                {error && <p role="alert" className="mt-5 rounded-xl border border-signal-red/30 bg-[#fdecee] px-4 py-3 text-[.88rem] text-[#9b1226]">{error}</p>}
                <p className="mt-6 flex items-center gap-2 text-[.78rem] text-ink/55"><ShieldCheck className="h-4 w-4" /> Secure payment by Razorpay: UPI, cards, net banking and wallets.</p>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
