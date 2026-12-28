import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader, X } from 'lucide-react';
import type { Filters } from '@/lib/placement';
import { LEVEL, SECTION_TITLE, skillsApi, type CohortGaps, type SkillReport } from '@/lib/skills';
import SkillGapReport from '@/components/skills/SkillGapReport';

const pct = (v: number | null | undefined) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');
const SHOW = 10;

/** The weakest topics for the filtered students, overall and by department. */
export function CohortTopicGaps({ filters, refreshKey }: { filters: Filters; refreshKey: number }) {
  const [data, setData] = useState<CohortGaps | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const key = JSON.stringify({ ...filters, sort: undefined });
  useEffect(() => {
    let live = true;
    setError('');
    skillsApi.cohort(JSON.parse(key) as Filters).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e instanceof Error ? e.message : 'Could not load topic gaps.'); });
    return () => { live = false; };
  }, [key, refreshKey]);

  if (error) return <p role="alert" className="text-[.82rem] text-[#9b1226]">{error}</p>;
  if (!data) return null;
  const shown = all ? data.topics : data.topics.slice(0, SHOW);
  const depts = data.departments.filter((d) => data.topics.some((t) => t.departments[d]));
  return (
    <section className="rounded-2xl border border-ink/10 bg-white p-5">
      <h3 className="text-lg text-ink">Topic gaps</h3>
      <p className="mt-1 text-[.8rem] text-ink/60">Average score per topic for these students, weakest first. A figure needs at least {data.minCohort} students with answers on that topic.</p>
      {data.topics.length === 0 ? (
        <p className="mt-4 text-[.85rem] text-ink/65">Not enough marked answers yet{data.students ? ` (${data.students} students with finished attempts)` : ''}.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[.82rem]">
            <thead className="text-[.72rem] text-ink/55">
              <tr>
                <th className="py-2 pr-3 font-normal">Topic</th>
                <th className="w-[24%] py-2 pr-3 font-normal">All students</th>
                {depts.map((d) => <th key={d} className="py-2 pr-3 text-right font-normal">{d}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.key} className="border-t border-ink/[.08]">
                  <td className="py-2.5 pr-3">
                    <p className="text-ink">{t.topic}</p>
                    <p className="text-[.7rem] text-ink/55">{SECTION_TITLE[t.section] ?? t.section}</p>
                  </td>
                  <td className="pr-3">
                    <div className="flex items-center gap-2" title={`${t.topic}: ${pct(t.overall.pct)} across ${t.overall.students} students`}>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-100"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, t.overall.pct))}%` }} /></div>
                      <span className="sx-mono w-10 text-right text-ink">{pct(t.overall.pct)}</span>
                      <span className={`hidden w-[5.25rem] shrink-0 rounded-full border px-1.5 py-0.5 text-center text-[.62rem] lg:inline-block ${LEVEL[t.level].tone}`}>{LEVEL[t.level].label}</span>
                    </div>
                  </td>
                  {depts.map((d) => <td key={d} className={`sx-mono pr-3 text-right ${(t.departments[d]?.pct ?? 100) < 50 ? 'text-[#9b1226]' : 'text-ink/75'}`} title={t.departments[d] ? `${t.departments[d].students} students` : 'Too few students'}>{pct(t.departments[d]?.pct)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {data.topics.length > SHOW && <button onClick={() => setAll((v) => !v)} className="mt-3 text-[.8rem] text-ink/65 hover:text-ink">{all ? 'Show the weakest only' : `Show all ${data.topics.length} topics`}</button>}
        </div>
      )}
    </section>
  );
}

/** One student's skill-gap report, over the placement view. */
export function StudentSkillDialog({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const [data, setData] = useState<{ student: { name: string; email: string }; report: SkillReport } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    skillsApi.student(studentId).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the report.'));
  }, [studentId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end bg-white/70 backdrop-blur-sm" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Skill-gap report" onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-3xl overflow-y-auto border-l border-[#e4e4ea] bg-white p-6 shadow-[-30px_0_80px_-40px_rgba(11,11,15,.35)] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="sx-eyebrow text-[.62rem] text-brand">Skill-gap report</p>
            <h2 className="mt-1 text-2xl text-ink">{data?.student.name || data?.student.email || 'Student'}</h2>
            {data?.student.name && <p className="text-[.8rem] text-ink/60">{data.student.email}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full border border-ink/[.12] text-ink/70 hover:text-ink"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-6">
          {error && <p role="alert" className="text-sm text-[#9b1226]">{error}</p>}
          {!data && !error && <div className="flex justify-center py-16 text-ink/65"><Loader className="h-5 w-5 animate-spin" /></div>}
          {data && <SkillGapReport report={data.report} audience="recruiter" />}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
