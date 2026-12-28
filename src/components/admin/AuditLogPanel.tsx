import { useCallback, useEffect, useState } from 'react';
import { Download, Loader, RefreshCw, ScrollText } from 'lucide-react';
import { AUDIT_ACTIONS, auditApi, type AuditEvent } from '@/lib/reviews';

const fmt = (v: string) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });

function Changes({ e }: { e: AuditEvent }) {
  const keys = [...new Set([...Object.keys(e.before ?? {}), ...Object.keys(e.after ?? {})])];
  if (!keys.length && !e.note) return null;
  const show = (v: unknown) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return (
    <div className="mt-2 space-y-0.5 text-[.75rem] text-white/50">
      {keys.map((k) => (
        <p key={k} className="sx-mono break-all">{k}: {e.before && k in e.before ? <>{show(e.before[k])} → </> : null}{show(e.after?.[k])}</p>
      ))}
      {e.note && <p className="text-white/60">“{e.note}”</p>}
    </div>
  );
}

/** Read-only history of who changed exams, assignments, scores and access. */
export default function AuditLogPanel() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const range = { action, from: from ? new Date(from).toISOString() : '', to: to ? new Date(`${to}T23:59:59`).toISOString() : '' };

  const load = useCallback(async (before: string | null = null) => {
    setBusy(before ? 'more' : 'load');
    try {
      const r = await auditApi.list({ ...range, before });
      setEvents((prev) => (before && prev ? [...prev, ...r.events] : r.events));
      setNext(r.nextBefore);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the audit log.');
    } finally {
      setBusy('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, from, to]);
  useEffect(() => { void load(); }, [load]);

  const exportCsv = async () => {
    setBusy('export');
    try {
      await auditApi.exportCsv(range);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not export the audit log.');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70">
      <div className="flex flex-wrap items-end gap-3 border-b border-white/[.06] p-4">
        <label className="text-[.7rem] text-white/45">Action
          <select value={action} onChange={(e) => setAction(e.target.value)} className="mt-1 block rounded-full border border-white/10 bg-ink-950 px-3 py-2 text-[.8rem] text-ivory outline-none">
            <option value="">All actions</option>
            {Object.entries(AUDIT_ACTIONS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="text-[.7rem] text-white/45">From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-full border border-white/10 bg-ink-950 px-3 py-1.5 text-[.8rem] text-ivory outline-none" />
        </label>
        <label className="text-[.7rem] text-white/45">To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-full border border-white/10 bg-ink-950 px-3 py-1.5 text-[.8rem] text-ivory outline-none" />
        </label>
        <div className="ml-auto flex gap-2">
          <button onClick={() => void load()} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
          <button onClick={() => void exportCsv()} disabled={!!busy || !events?.length} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40">{busy === 'export' ? <Loader className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Export CSV</button>
        </div>
      </div>
      {error && <p role="alert" className="m-4 rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.8rem] text-red-200">{error}</p>}
      {!events ? (
        <p className="flex items-center gap-2 p-8 text-sm text-white/45"><Loader className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : events.length === 0 ? (
        <div className="grid place-items-center p-12 text-center text-white/45"><ScrollText className="h-8 w-8 text-white/25" /><p className="mt-3 text-[.88rem]">Nothing recorded for this filter yet.</p></div>
      ) : (
        <ol className="divide-y divide-white/[.05]">
          {events.map((e) => (
            <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <span className="sx-mono text-[.72rem] text-white/40">{fmt(e.at)}</span>
              <div className="min-w-0">
                <p className="text-[.85rem] text-ivory">{AUDIT_ACTIONS[e.action] ?? e.action}{e.target?.label ? <span className="text-white/50"> · {e.target.label}</span> : null}</p>
                <p className="text-[.72rem] text-white/40">by {e.actor.label ?? e.actor.id ?? 'unknown'}{e.requestId ? ` · request ${e.requestId.slice(0, 8)}` : ''}</p>
                <Changes e={e} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {next && <div className="border-t border-white/[.06] p-3 text-center"><button onClick={() => void load(next)} disabled={busy === 'more'} className="text-[.8rem] text-volt hover:underline disabled:opacity-50">{busy === 'more' ? 'Loading…' : 'Load older events'}</button></div>}
    </section>
  );
}
