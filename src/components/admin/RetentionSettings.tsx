import { useEffect, useState } from 'react';
import { Loader } from 'lucide-react';
import { apiGet, apiPut } from '@/lib/api';

interface Retention {
  own: { recordingsDays: number | null; snapshotsDays: number | null; faceDays?: number | null } | null;
  effective: { recordingsDays: number | null; snapshotsDays: number | null; faceDays?: number | null };
  maxDays: number;
  lastRunAt: string | null;
}

/** How long recordings, proctoring snapshots and face templates are kept after an attempt ends. */
export default function RetentionSettings() {
  const [data, setData] = useState<Retention | null>(null);
  const [rec, setRec] = useState('');
  const [snap, setSnap] = useState('');
  const [face, setFace] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    apiGet<Retention>('/api/org/retention').then((r) => {
      setData(r);
      setRec(r.own?.recordingsDays ? String(r.own.recordingsDays) : '');
      setSnap(r.own?.snapshotsDays ? String(r.own.snapshotsDays) : '');
      setFace(r.own?.faceDays ? String(r.own.faceDays) : '');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the retention settings.'));
  }, []);
  if (!data?.own) return null; // the platform default is set on the server
  const save = async () => {
    setBusy(true); setError(''); setMsg('');
    try {
      await apiPut('/api/org/retention', { recordingsDays: rec.trim() ? Number(rec) : null, snapshotsDays: snap.trim() ? Number(snap) : null, faceDays: face.trim() ? Number(face) : null });
      setMsg('Saved. Older files are removed within the hour.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally { setBusy(false); }
  };
  const field = 'mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.88rem] text-ivory outline-none focus:border-volt/50';
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
      <h3 className="text-lg text-ivory">Data retention</h3>
      <p className="mt-1 text-[.85rem] text-white/50">How long to keep spoken and video answers, proctoring snapshots and face templates after an attempt ends. A face template counts from the candidate's last attempt; they enroll again before their next exam. Leave a field empty to keep them until the candidate's account is deleted. Scores, answers and reports are not affected.</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="text-[.75rem] text-white/55">Recordings (days)<input type="number" min={1} max={data.maxDays} value={rec} onChange={(e) => setRec(e.target.value)} placeholder="Keep" className={field} /></label>
        <label className="text-[.75rem] text-white/55">Snapshots (days)<input type="number" min={1} max={data.maxDays} value={snap} onChange={(e) => setSnap(e.target.value)} placeholder="Keep" className={field} /></label>
        <label className="text-[.75rem] text-white/55">Face data (days)<input type="number" min={1} max={data.maxDays} value={face} onChange={(e) => setFace(e.target.value)} placeholder="Keep" className={field} /></label>
        <button type="submit" disabled={busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy && <Loader className="h-4 w-4 animate-spin" />} Save</button>
      </form>
      {data.lastRunAt && <p className="mt-2 text-[.72rem] text-white/35">Last clean-up {new Date(data.lastRunAt).toLocaleString()}.</p>}
      {msg && <p role="status" className="mt-2 text-[.8rem] text-volt">{msg}</p>}
      {error && <p role="alert" className="mt-2 text-[.8rem] text-red-200">{error}</p>}
    </section>
  );
}
