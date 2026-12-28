import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileJson, Loader, Trash2, X } from 'lucide-react';
import { privacyApi, type ConsentChoice, type DeletionReport, type Notice, type NoticeKey } from '@/lib/privacy';
import { clearToken } from '@/lib/api';

const fmt = (v: string) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "Your data": download everything, see and change consent choices, delete the account. */
export default function PrivacyDialog({ open, onClose, onDeleted }: { open: boolean; onClose: () => void; onDeleted: () => void }) {
  const [notices, setNotices] = useState<Record<NoticeKey, Notice> | null>(null);
  const [consent, setConsent] = useState<Partial<Record<NoticeKey, ConsentChoice>>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [report, setReport] = useState<DeletionReport | null>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    privacyApi.consent().then((r) => { setNotices(r.notices); setConsent(r.consent); }).catch((e) => setError(e instanceof Error ? e.message : 'Could not load your settings.'));
  }, [open]);
  if (!open) return null;

  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); } finally { setBusy(''); }
  };
  const change = (k: NoticeKey, choice: 'accepted' | 'declined') => act(`consent-${k}`, async () => {
    const r = await privacyApi.choose(k, notices![k].version, choice);
    setConsent((c) => ({ ...c, [k]: { version: r.version, choice, at: r.at, current: true } }));
  });

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm" onClick={report ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="privacy-title" onClick={(e) => e.stopPropagation()} className="relative w-full max-w-2xl rounded-3xl border border-white/10 bg-ink-900 p-6 shadow-2xl sm:p-8">
        {!report && <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-white/50 hover:bg-white/5 hover:text-ivory"><X className="h-5 w-5" /></button>}
        <h2 id="privacy-title" className="text-2xl text-ivory">Your data</h2>
        {error && <p role="alert" className="mt-4 rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.85rem] text-red-200">{error}</p>}

        {report ? (
          <div className="mt-5 space-y-4" role="status">
            <p className="flex items-center gap-2 text-ivory"><CheckCircle2 className="h-5 w-5 text-volt" aria-hidden="true" /> Your account was deleted on {fmt(report.completedAt)}.</p>
            <div>
              <h3 className="text-[.8rem] uppercase tracking-[.14em] text-white/55">Removed</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[.88rem] text-white/70">{report.removed.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
            <div>
              <h3 className="text-[.8rem] uppercase tracking-[.14em] text-white/55">Kept, and why</h3>
              <ul className="mt-2 space-y-2 text-[.88rem] text-white/70">{report.retained.map((r) => <li key={r.record}><span className="text-ivory">{r.record}.</span> {r.reason}</li>)}</ul>
            </div>
            <button onClick={() => { clearToken(); onDeleted(); }} className="lx-btn-gold inline-flex h-11 items-center rounded-full px-6 text-[.85rem]">Done</button>
          </div>
        ) : (
          <>
            <section className="mt-6">
              <h3 className="text-[1rem] text-ivory">Download your data</h3>
              <p className="mt-1 text-[.85rem] text-white/55">A PDF with your account, attempts, answers, code, assistant chats, CVs, proctoring flags, review requests, payments and consent choices. The JSON file has the same records in full, in a form other apps can read, with links to your recordings and snapshots.</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button onClick={() => void act('export-pdf', privacyApi.exportPdf)} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-50">{busy === 'export-pdf' ? <Loader className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />} Download my data (PDF)</button>
                <button onClick={() => void act('export', privacyApi.exportData)} disabled={!!busy} className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[.8rem] text-white/60 underline-offset-4 hover:text-ivory hover:underline disabled:opacity-50">{busy === 'export' ? <Loader className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileJson className="h-4 w-4" aria-hidden="true" />} Complete data (JSON)</button>
              </div>
            </section>

            <section className="mt-7">
              <h3 className="text-[1rem] text-ivory">Permissions</h3>
              {!notices ? <p className="mt-2 flex items-center gap-2 text-[.85rem] text-white/55"><Loader className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…</p> : (
                <ul className="mt-3 divide-y divide-white/[.06] rounded-2xl border border-white/[.08]">
                  {(Object.keys(notices) as NoticeKey[]).map((k) => {
                    const c = consent[k];
                    const on = c?.choice === 'accepted' && c.current;
                    return (
                      <li key={k} className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="text-[.9rem] text-ivory">{notices[k].title}</p>
                          <p className="text-[.75rem] text-white/55">{c ? `${c.choice === 'accepted' ? 'Allowed' : 'Not allowed'} on ${fmt(c.at)}${c.current ? '' : ' (the notice has changed since)'}` : 'Not asked yet'}</p>
                        </div>
                        <button onClick={() => void change(k, on ? 'declined' : 'accepted')} disabled={!!busy} aria-pressed={on} className={`h-9 rounded-full border px-4 text-[.78rem] disabled:opacity-50 ${on ? 'border-white/15 text-white/70 hover:text-ivory' : 'border-volt/40 text-volt hover:bg-volt/10'}`}>
                          {busy === `consent-${k}` ? <Loader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : on ? 'Withdraw' : 'Allow'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 text-[.75rem] text-white/55">Withdrawing stops new recordings, snapshots or face enrollment. Data already stored stays until your institution's retention period ends or you delete your account.</p>
            </section>

            <section className="mt-7 rounded-2xl border border-signal-red/25 p-4">
              <h3 className="text-[1rem] text-ivory">Delete your account</h3>
              <p className="mt-1 text-[.85rem] text-white/55">This removes your account, face description, attempts, answers and recordings straight away. It cannot be undone.</p>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)} className="mt-3 inline-flex h-10 items-center gap-2 rounded-full border border-signal-red/40 px-4 text-[.82rem] text-signal-red hover:bg-signal-red/10"><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete my account</button>
              ) : (
                <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void act('delete', async () => setReport(await privacyApi.deleteAccount(password))); }}>
                  <label className="sr-only" htmlFor="delete-password">Your password</label>
                  <input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className="min-w-0 flex-1 rounded-full border border-white/10 bg-ink-950 px-4 py-2 text-[.85rem] text-ivory outline-none focus:border-signal-red/50" />
                  <button type="submit" disabled={!password || !!busy} className="inline-flex h-10 items-center gap-2 rounded-full bg-signal-red px-5 text-[.82rem] font-semibold text-ink-950 disabled:opacity-50">{busy === 'delete' && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />} Delete permanently</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="h-10 px-3 text-[.82rem] text-white/50 hover:text-ivory">Cancel</button>
                </form>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
