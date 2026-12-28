import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Building2, Check, Loader, ShieldCheck, X } from 'lucide-react';
import { billingApi, buyEnterprise, rupees, type InstitutionForm, type OrgInfo, type PlansResponse } from '@/lib/billing';

interface Props {
  open: boolean;
  onClose: () => void;
  /** renewing a signed-in institution: no form, the licence is extended */
  renew?: boolean;
  onDone: (r: { token: string | null; org: OrgInfo }) => void;
}

const input = 'h-12 w-full rounded-lg border border-[#dcdce2] bg-white px-4 text-[16px] text-ink placeholder:text-ink/40 outline-none transition focus:border-brand/60 focus:ring-4 focus:ring-brand/10';
const EMPTY: InstitutionForm = { institution: '', name: '', email: '', phone: '', password: '' };

export default function EnterpriseDialog({ open, onClose, renew = false, onDone }: Props) {
  const [data, setData] = useState<PlansResponse | null>(null);
  const [plan, setPlan] = useState('ent_year');
  const [form, setForm] = useState<InstitutionForm>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<OrgInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(''); setDone(null);
    billingApi.plans().then(setData).catch(() => setError('Could not load the plans.'));
  }, [open]);

  const valid = renew || (form.institution.trim().length >= 3 && form.name.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) && /^\+?[0-9 ]{10,15}$/.test(form.phone.trim()) && form.password.length >= 8);
  const chosen = data?.enterprise.find((p) => p.id === plan);

  const pay = async () => {
    setBusy(true); setError('');
    try {
      const r = await buyEnterprise(plan, renew ? undefined : { ...form, email: form.email.trim(), phone: form.phone.trim() });
      setDone(r.org);
      onDone(r);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'dismissed') setError(msg || 'The payment did not go through.');
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof InstitutionForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-ink/40 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="ent-title" onClick={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="relative my-8 w-full max-w-[960px] rounded-2xl border border-[#e4e4ea] bg-white p-6 shadow-[0_40px_90px_-40px_rgba(11,11,15,.45)] sm:p-8">
            <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-ink/65 hover:bg-ink/[.04] hover:text-ink"><X className="h-5 w-5" /></button>

            {done ? (
              <div className="py-8 text-center">
                <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand text-white"><Building2 className="h-8 w-8" /></div>
                <h2 id="ent-title" className="font-display mt-6 text-[2.2rem] font-light leading-tight text-ink">{renew ? 'Licence renewed.' : <>Welcome to Hirex <em className="lx-text-gold">Enterprise.</em></>}</h2>
                <p className="mt-3 text-ink/65">{done.name} is active until {new Date(done.validUntil).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
                {!renew && (
                  <div className="mx-auto mt-6 max-w-md rounded-2xl border border-brand/30 bg-brand/[.05] p-5 text-left">
                    <p className="text-[.85rem] text-ink/70">Share this institution code with your students. They enter it when they sign up, and get Hirex Pro included.</p>
                    <p className="sx-mono mt-3 text-3xl tracking-[.2em] text-brand">{done.joinCode}</p>
                    <p className="mt-3 text-[.8rem] text-ink/60">Your recruiter login is {form.email.trim()} with the password you chose.</p>
                  </div>
                )}
                <button onClick={onClose} className="lx-btn-gold mt-8 inline-flex h-12 items-center rounded-full px-8 text-sm">{renew ? 'Done' : 'Open the console'}</button>
              </div>
            ) : (
              <>
                <p className="inline-flex items-center gap-2 text-[.78rem] font-semibold text-brand"><Building2 className="h-4 w-4" /> Hirex Enterprise · for colleges and institutions</p>
                <h2 id="ent-title" className="font-display mt-3 text-[2.1rem] font-light leading-[1.05] text-ink sm:text-[2.6rem]">{renew ? <>Renew your <em className="lx-text-gold">licence.</em></> : <>Run your placement season <em className="lx-text-gold">on Hirex.</em></>}</h2>
                <ul className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(data?.enterprisePerks ?? []).map((p) => <li key={p} className="flex items-start gap-2 text-[.86rem] text-ink/75"><Check className="mt-0.5 h-4 w-4 flex-none text-brand" />{p}</li>)}
                </ul>

                {!data && !error && <div className="mt-10 flex justify-center text-ink/60"><Loader className="h-5 w-5 animate-spin" /></div>}
                {data && !data.enabled && <p className="mt-8 rounded-xl border border-ink/[.12] p-4 text-ink/70">Online payment is not available yet. Contact AIZenera to set up your licence.</p>}
                {data?.enabled && (
                  <div className={`mt-7 grid gap-6 ${renew ? '' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]'}`}>
                    <div role="radiogroup" aria-label="Licence length" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                      {data.enterprise.map((p) => (
                        <button key={p.id} type="button" role="radio" aria-checked={plan === p.id} onClick={() => setPlan(p.id)}
                          className={`relative rounded-2xl border p-5 text-left transition ${plan === p.id ? 'border-brand/60 bg-brand/[.06]' : 'border-ink/[.12] bg-white hover:border-ink/25'}`}>
                          {p.best && <span className="absolute -top-3 right-5 rounded-full bg-brand px-3 py-1 text-[.7rem] font-semibold text-white">Save {rupees(4 * (data.enterprise.find((x) => !x.best)?.amount ?? 0) - p.amount)}</span>}
                          <span className="flex items-center justify-between gap-3">
                            <span className="text-[1.05rem] text-ink">{p.name}</span>
                            <span className={`h-5 w-5 rounded-full border-2 ${plan === p.id ? 'border-brand bg-brand' : 'border-ink/30'}`} />
                          </span>
                          <span className="mt-3 block font-display text-[2.4rem] font-light leading-none text-ink">{rupees(p.amount)}</span>
                          <span className="mt-2 block text-[.82rem] text-ink/65">{p.recruiters} recruiters · {p.students} students · {Math.round(p.days / 30.4)} months</span>
                        </button>
                      ))}
                    </div>
                    {!renew && (
                      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void pay(); }}>
                        <label className="sm:col-span-2"><span className="mb-1.5 block text-[.78rem] text-ink/65">Institution name</span><input id="ent-institution" className={input} value={form.institution} onChange={set('institution')} placeholder="e.g. Your Institute of Technology" /></label>
                        <label><span className="mb-1.5 block text-[.78rem] text-ink/65">Your name</span><input id="ent-name" className={input} value={form.name} onChange={set('name')} autoComplete="name" /></label>
                        <label><span className="mb-1.5 block text-[.78rem] text-ink/65">Phone</span><input id="ent-phone" className={input} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="+91 98xxx xxxxx" /></label>
                        <label className="sm:col-span-2"><span className="mb-1.5 block text-[.78rem] text-ink/65">Work email (your recruiter login)</span><input id="ent-email" type="email" className={input} value={form.email} onChange={set('email')} autoComplete="email" /></label>
                        <label className="sm:col-span-2"><span className="mb-1.5 block text-[.78rem] text-ink/65">Choose a password (8+ characters)</span><input id="ent-password" type="password" className={input} value={form.password} onChange={set('password')} autoComplete="new-password" /></label>
                        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
                      </form>
                    )}
                  </div>
                )}
                {error && <p role="alert" className="mt-5 rounded-xl border border-signal-red/30 bg-[#fdecee] px-4 py-3 text-[.88rem] text-[#9b1226]">{error}</p>}
                {data?.enabled && (
                  <div className="mt-6 flex flex-col-reverse items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <p className="flex items-center gap-2 text-[.78rem] text-ink/55"><ShieldCheck className="h-4 w-4" /> Secure payment by Razorpay. A second recruiter can be added from the console.</p>
                    <button onClick={() => void pay()} disabled={!valid || busy} className="lx-btn-gold inline-flex h-12 items-center gap-2 rounded-full px-7 text-[.9rem] disabled:opacity-40">
                      {busy ? <><Loader className="h-4 w-4 animate-spin" /> Opening Razorpay…</> : `Pay ${chosen ? rupees(chosen.amount) : ''}`}
                    </button>
                  </div>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
