import RetentionSettings from './RetentionSettings';
import { useEffect, useState } from 'react';
import { Building2, Copy, Check, Loader, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import AnalyticsPanel, { AnalyticsOptOut } from './AnalyticsPanel';
import { billingApi, rupees, type OrgResponse, type OrgInfo } from '@/lib/billing';
import SetupChecklist from './SetupChecklist';
import EnterpriseDialog from '@/components/billing/EnterpriseDialog';
import SsoSettings from './SsoSettings';

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
const input = 'h-11 w-full rounded-xl border border-ink/[.12] bg-white px-4 text-[15px] text-ink placeholder:text-ink/40 outline-none focus:border-brand/60';

function Meter({ label, used, cap }: { label: string; used: number; cap: number }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, cap)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between"><span className="text-[.8rem] text-ink/65">{label}</span><span className="sx-mono text-[.9rem] text-ink">{used} / {cap}</span></div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper-100" role="meter" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={cap}>
        <div className={`h-full rounded-full ${pct >= 90 ? 'bg-signal-amber-fill' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function OrgCard({ org }: { org: OrgInfo }) {
  return (
    <div className="rounded-2xl border border-ink/10 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[1.05rem] text-ink">{org.name}</p>
          <p className="mt-1 text-[.78rem] text-ink/60">{org.planName} · {org.active ? `${daysLeft(org.validUntil)} days left` : 'expired'} · code <span className="sx-mono text-ink/75">{org.joinCode}</span></p>
          {org.contact && <p className="mt-1 text-[.78rem] text-ink/55">{org.contact.name} · {org.contact.email}</p>}
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[.7rem] ${org.active ? 'bg-brand/15 text-brand' : 'bg-signal-red/15 text-red-800'}`}>{org.active ? 'Active' : 'Expired'}</span>
      </div>
      {org.usage && <div className="mt-4 grid gap-4 sm:grid-cols-2"><Meter label="Students" used={org.usage.students} cap={org.seats.students} /><Meter label="Recruiters" used={org.usage.recruiters} cap={org.seats.recruiters} /></div>}
    </div>
  );
}

export default function InstitutionPanel() {
  const [data, setData] = useState<OrgResponse | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [renew, setRenew] = useState(false);

  const load = () => billingApi.org().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the institution.'));
  useEffect(() => { void load(); }, []);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setError('');
    try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(''); }
  };

  if (!data) return error ? <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-4 text-sm text-red-800">{error}</p> : <div className="flex justify-center py-20 text-ink/65"><Loader className="h-5 w-5 animate-spin" /></div>;

  if (data.platform) {
    const orgs = data.orgs ?? [];
    return (
      <div className="space-y-4">
        <SetupChecklist />
        <p className="text-[.9rem] text-ink/65">{orgs.length ? `${orgs.length} institution${orgs.length === 1 ? '' : 's'} on Hirex Enterprise.` : 'No institutions yet. Colleges buy Enterprise from the recruiter sign-in page.'}</p>
        <div className="grid gap-4 lg:grid-cols-2">{orgs.map((o) => <OrgCard key={o.id} org={o} />)}</div>
        <AnalyticsPanel />
      </div>
    );
  }

  const org = data.org!;
  const recruiters = data.recruiters ?? [];
  const seatsFull = recruiters.length >= org.seats.recruiters;
  const formOk = form.name.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) && form.password.length >= 8;

  return (
    <div className="space-y-5">
      <AnalyticsOptOut />
      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-4 text-sm text-red-800">{error}</p>}
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="rounded-2xl border border-ink/10 bg-white p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-2 text-[.78rem] text-brand"><Building2 className="h-4 w-4" /> {org.planName}</p>
              <h2 className="mt-2 text-2xl text-ink">{org.name}</h2>
              <p className="mt-1 text-[.85rem] text-ink/65">{org.active ? `Active until ${date(org.validUntil)} · ${daysLeft(org.validUntil)} days left` : `Expired on ${date(org.validUntil)}`}</p>
            </div>
            <button onClick={() => setRenew(true)} className="lx-btn-gold inline-flex h-10 flex-none items-center rounded-full px-5 text-[.8rem]">Renew</button>
          </div>
          {org.usage && <div className="mt-6 grid gap-5 sm:grid-cols-2"><Meter label="Students" used={org.usage.students} cap={org.seats.students} /><Meter label="Recruiters" used={org.usage.recruiters} cap={org.seats.recruiters} /></div>}
        </section>

        <section className="rounded-2xl border border-brand/25 bg-brand/[.04] p-6">
          <p className="text-[.8rem] text-ink/65">Institution code</p>
          <p className="sx-mono mt-2 text-4xl tracking-[.2em] text-brand">{org.joinCode}</p>
          <p className="mt-3 text-[.82rem] text-ink/65">Students enter this code when they sign up (or under Go Pro). They join your institution and get Pro until your licence ends.</p>
          <div className="mt-4 flex gap-2">
            <button onClick={() => { void navigator.clipboard.writeText(org.joinCode); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
            <button disabled={busy === 'code'} onClick={() => { if (confirm('Make a new code? The old code stops working; students who already joined stay.')) void act('code', billingApi.rotateCode); }} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]">
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'code' ? 'animate-spin' : ''}`} /> New code
            </button>
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-ink/10 bg-white p-6">
        <h3 className="text-lg text-ink">Recruiters <span className="text-ink/55">· {recruiters.length} of {org.seats.recruiters}</span></h3>
        <ul className="mt-4 divide-y divide-ink/[.08]">
          {recruiters.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-3">
              <div><p className="text-ink">{r.name}{r.id === data.me && <span className="ml-2 text-[.72rem] text-ink/55">(you)</span>}</p><p className="text-[.8rem] text-ink/60">{r.email}</p></div>
              {r.id !== data.me && (
                <button aria-label={`Remove ${r.name}`} disabled={busy === r.id} onClick={() => { if (confirm(`Remove ${r.name}? They can no longer sign in.`)) void act(r.id, () => billingApi.removeRecruiter(r.id)); }} className="grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-signal-red/10 hover:text-red-800"><Trash2 className="h-4 w-4" /></button>
              )}
            </li>
          ))}
        </ul>
        {seatsFull ? (
          <p className="mt-4 text-[.82rem] text-ink/60">Both recruiter seats are in use. Remove one to add someone else.</p>
        ) : (
          <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1.3fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); if (formOk) void act('add', async () => { await billingApi.addRecruiter({ ...form, email: form.email.trim() }); setForm({ name: '', email: '', password: '' }); }); }}>
            <input aria-label="Name" className={input} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input aria-label="Email" type="email" className={input} placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <input aria-label="Password" type="password" autoComplete="new-password" className={input} placeholder="Password (8+)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <button disabled={!formOk || busy === 'add'} className="lx-btn-gold inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-40"><UserPlus className="h-4 w-4" /> Add</button>
          </form>
        )}
      </section>

      <SsoSettings />

      {!!data.payments?.length && (
        <section className="rounded-2xl border border-ink/10 bg-white p-6">
          <h3 className="text-lg text-ink">Licence payments</h3>
          <ul className="mt-3 divide-y divide-ink/[.08] text-[.86rem]">
            {data.payments.map((p) => <li key={p.id} className="flex justify-between py-2.5 text-ink/70"><span>{date(p.paidAt)} · <span className="sx-mono text-ink/55">{p.paymentId}</span></span><span className="text-ink">{rupees(p.amount)}</span></li>)}
          </ul>
        </section>
      )}

      <RetentionSettings />

      <EnterpriseDialog open={renew} renew onClose={() => setRenew(false)} onDone={() => void load()} />
    </div>
  );
}
