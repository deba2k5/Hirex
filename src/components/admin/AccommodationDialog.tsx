import { useState } from 'react';
import { Loader, X } from 'lucide-react';
import { examsApi, type Accommodation } from '@/lib/scheduledExams';

/** Set or remove one candidate's accommodation for one exam. */
export default function AccommodationDialog({ examId, candidate, current, onClose }: {
  examId: string;
  candidate: { userId: string; name: string; email: string };
  current: Accommodation | null;
  onClose: (changed: boolean) => void;
}) {
  const [extra, setExtra] = useState(String(current?.extraMinutes ?? 0));
  const [breaks, setBreaks] = useState(String(current?.breakMinutes ?? 0));
  const [assistive, setAssistive] = useState(current?.assistiveTech ?? false);
  const [note, setNote] = useState(current?.note ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError('');
    try {
      await fn();
      onClose(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
      setBusy('');
    }
  };
  const field = 'mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.88rem] text-ivory outline-none focus:border-volt/50';
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => onClose(false)}>
      <form role="dialog" aria-modal="true" aria-labelledby="acc-title" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void run('save', () => examsApi.setAccommodation(examId, candidate.userId, { extraMinutes: Number(extra) || 0, breakMinutes: Number(breaks) || 0, assistiveTech: assistive, note })); }} className="relative w-full max-w-md rounded-3xl border border-white/10 bg-ink-900 p-6">
        <button type="button" onClick={() => onClose(false)} aria-label="Close" className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-white/50 hover:text-ivory"><X className="h-4 w-4" /></button>
        <h2 id="acc-title" className="text-xl text-ivory">Accommodation</h2>
        <p className="mt-1 text-[.82rem] text-white/50">{candidate.name || candidate.email}. Applies only to this candidate in this exam, and is shown to them before they start.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="text-[.75rem] text-white/55">Extra time (minutes)<input type="number" min={0} max={600} value={extra} onChange={(e) => setExtra(e.target.value)} className={field} /></label>
          <label className="text-[.75rem] text-white/55">Break time (minutes)<input type="number" min={0} max={180} value={breaks} onChange={(e) => setBreaks(e.target.value)} className={field} /></label>
        </div>
        <label className="mt-4 flex items-start gap-3 text-[.85rem] text-white/75">
          <input type="checkbox" checked={assistive} onChange={(e) => setAssistive(e.target.checked)} className="mt-1 h-4 w-4 accent-[#c8ff2e]" />
          <span>Approved assistive technology. Leaving the tab or looking away is noted, not flagged, and never ends the exam.</span>
        </label>
        <label className="mt-4 block text-[.75rem] text-white/55">Note for the candidate (optional)<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={field} /></label>
        {error && <p role="alert" className="mt-3 text-[.8rem] text-red-200">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-between gap-2">
          {current ? <button type="button" disabled={!!busy} onClick={() => void run('remove', () => examsApi.removeAccommodation(examId, candidate.userId))} className="h-10 rounded-full border border-signal-red/40 px-4 text-[.8rem] text-signal-red hover:bg-signal-red/10 disabled:opacity-40">{busy === 'remove' ? 'Removing…' : 'Remove'}</button> : <span />}
          <button type="submit" disabled={!!busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy === 'save' && <Loader className="h-4 w-4 animate-spin" />} Save</button>
        </div>
      </form>
    </div>
  );
}
