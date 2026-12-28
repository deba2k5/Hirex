import { useEffect, useState } from 'react';
import { BarChart3, Loader } from 'lucide-react';
import { apiGet, apiPut } from '@/lib/api';

interface Summary {
  enabled: boolean; include: string[]; signups: number;
  funnel: Array<{ step: string; organizations: number }>;
  retention: Array<{ week: number; recruiters: number; returned: number; pct: number | null }>;
  organizations: Array<{ orgId: string; name: string | null; candidatesJoined: number; firstExamScheduledAt: string | null; examsScheduled: number; attemptsStarted: number; attemptsCompleted: number; activeRecruiters: number; recruiterActiveDays: number }>;
}
const STEP: Record<string, string> = { 'org.created': 'Institution set up', 'candidate.joined_org': 'Students joined', 'exam.scheduled': 'First exam published', 'exam.started': 'Attempts started', 'exam.completed': 'Attempts completed' };

/** Pilot activation and retention for the platform admin. Counts only: no answers, names or emails. */
export default function AnalyticsPanel() {
  const [data, setData] = useState<Summary | null>(null);
  const [withTest, setWithTest] = useState(false);
  useEffect(() => { apiGet<Summary>(`/api/admin/analytics?include=${withTest ? 'real,test' : 'real'}`).then(setData).catch(() => setData(null)); }, [withTest]);
  if (!data) return null;
  const max = Math.max(1, ...data.funnel.map((f) => f.organizations));
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6" aria-labelledby="analytics-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="analytics-title" className="flex items-center gap-2 text-lg text-ivory"><BarChart3 className="h-4 w-4 text-volt" aria-hidden="true" /> Pilot activation</h3>
        <label className="flex items-center gap-2 text-[.8rem] text-white/65"><input type="checkbox" checked={withTest} onChange={(e) => setWithTest(e.target.checked)} className="h-4 w-4 accent-[#c8ff2e]" /> Include test traffic</label>
      </div>
      {!data.enabled && <p className="mt-2 text-[.82rem] text-signal-amber">Analytics is turned off (ANALYTICS=off). Nothing new is recorded.</p>}
      <p className="mt-1 text-[.8rem] text-white/60">{data.signups} candidate sign-ups. Demo workspaces are never counted.</p>
      <ol className="mt-4 space-y-2">
        {data.funnel.map((f) => (
          <li key={f.step} className="grid grid-cols-[11rem_minmax(0,1fr)_3rem] items-center gap-3 text-[.82rem]">
            <span className="text-white/75">{STEP[f.step] ?? f.step}</span>
            <span className="h-2 rounded-full bg-white/[.06]"><span className="block h-2 rounded-full bg-volt" style={{ width: `${(f.organizations / max) * 100}%` }} /></span>
            <span className="sx-mono text-right text-ivory">{f.organizations}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[.72rem] text-white/55">Institutions that reached each step.</p>
      <h4 className="mt-5 text-[.9rem] text-ivory">Recruiters coming back</h4>
      <div className="mt-2 grid grid-cols-4 gap-2 text-center">
        {data.retention.map((r) => <div key={r.week} className="rounded-xl border border-white/[.07] p-3"><p className="text-[.7rem] text-white/55">Week {r.week}</p><p className="sx-mono mt-1 text-lg text-ivory">{r.pct == null ? '—' : `${r.pct}%`}</p><p className="text-[.68rem] text-white/55">{r.returned}/{r.recruiters}</p></div>)}
      </div>
      {data.organizations.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[.8rem]">
            <thead className="text-white/55"><tr>{['Institution', 'Students', 'First exam', 'Exams', 'Started', 'Completed', 'Recruiters', 'Active days'].map((h) => <th key={h} className="py-2 pr-3 font-normal">{h}</th>)}</tr></thead>
            <tbody>{data.organizations.map((o) => (
              <tr key={o.orgId} className="border-t border-white/[.06] text-white/75">
                <td className="py-2 pr-3 text-ivory">{o.name ?? o.orgId}</td><td className="py-2 pr-3">{o.candidatesJoined}</td>
                <td className="py-2 pr-3">{o.firstExamScheduledAt ? new Date(o.firstExamScheduledAt).toLocaleDateString() : '—'}</td>
                <td className="py-2 pr-3">{o.examsScheduled}</td><td className="py-2 pr-3">{o.attemptsStarted}</td><td className="py-2 pr-3">{o.attemptsCompleted}</td>
                <td className="py-2 pr-3">{o.activeRecruiters}</td><td className="py-2 pr-3">{o.recruiterActiveDays}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** An institution's switch to stop product analytics. */
export function AnalyticsOptOut() {
  const [optOut, setOptOut] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiGet<{ optOut: boolean }>('/api/analytics/opt-out').then((r) => setOptOut(r.optOut)).catch(() => setOptOut(null)); }, []);
  if (optOut === null) return null;
  const toggle = async () => { setBusy(true); try { setOptOut((await apiPut<{ optOut: boolean }>('/api/analytics/opt-out', { optOut: !optOut })).optOut); } finally { setBusy(false); } };
  return (
    <p className="flex flex-wrap items-center gap-2 text-[.8rem] text-white/65">
      Product analytics (counts of setup, exams and recruiter visits; no names, answers or recordings): <span className="text-ivory">{optOut ? 'off' : 'on'}</span>
      <button onClick={() => void toggle()} disabled={busy} className="rounded-full border border-white/15 px-3 py-1 text-[.75rem] text-white/75 hover:text-ivory disabled:opacity-50">{busy ? <Loader className="h-3 w-3 animate-spin" /> : optOut ? 'Turn on' : 'Turn off and delete'}</button>
    </p>
  );
}
