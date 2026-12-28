import { useState } from 'react';
import { ArrowRight, ChevronDown, Sparkles, Target, TrendingUp } from 'lucide-react';
import { LEVEL, SECTION_TITLE, type SkillReport, type SkillTopic } from '@/lib/skills';

const pct = (v: number | null | undefined) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');
const signed = (v: number) => (Math.round(v) === 0 ? '±0' : `${v > 0 ? '+' : ''}${Math.round(v)}`);

/** Score bar with the cohort average as a tick. The numbers sit beside it, so the bar is never the only cue. */
function ScoreBar({ value, cohort, label }: { value: number; cohort: number | null; label: string }) {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  return (
    <div className="relative h-2.5 w-full rounded-full bg-white/[.06]" role="img" aria-label={`${label}: ${Math.round(value)}%${cohort !== null ? `, cohort ${Math.round(cohort)}%` : ''}`}>
      <div className="h-full rounded-full bg-volt" style={{ width: `${clamp(value)}%` }} />
      {cohort !== null && <span className="absolute -top-1 h-[18px] w-[2px] rounded-full bg-ivory/80 ring-2 ring-ink-950" style={{ left: `calc(${clamp(cohort)}% - 1px)` }} />}
    </div>
  );
}

function TopicRow({ t }: { t: SkillTopic }) {
  const [open, setOpen] = useState(false);
  const subs = t.subtopics.filter((s) => s.name !== 'General' || t.subtopics.length > 1);
  return (
    <li className="border-t border-white/[.06] py-3 first:border-t-0">
      <div className="grid items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_9rem_6rem]">
        <div className="min-w-0">
          <p className="truncate text-[.9rem] text-ivory" title={t.topic}>{t.topic}</p>
          <p className="text-[.7rem] text-white/40">{t.questions} question{t.questions === 1 ? '' : 's'}</p>
        </div>
        <ScoreBar value={t.pct} cohort={t.cohortPct} label={t.topic} />
        <p className="sx-mono text-[.82rem] text-ivory sm:text-right">
          {pct(t.pct)}
          {t.delta !== null && <span className={`ml-2 text-[.75rem] ${t.delta >= 0 ? 'text-volt' : 'text-white/50'}`}>{signed(t.delta)} vs {pct(t.cohortPct)}</span>}
        </p>
        <span className="flex items-center justify-start gap-2 sm:justify-end">
          <span className={`rounded-full border px-2 py-0.5 text-[.68rem] ${LEVEL[t.level].tone}`}>{LEVEL[t.level].label}</span>
          {subs.length > 0 && (
            <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} subtopics for ${t.topic}`} className="grid h-6 w-6 place-items-center rounded-full text-white/40 hover:text-ivory">
              <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
        </span>
      </div>
      {open && (
        <ul className="mt-2 space-y-1 pl-3 text-[.78rem]">
          {subs.map((s) => (
            <li key={s.name} className="flex items-center justify-between gap-3 text-white/60"><span>{s.name} <span className="text-white/30">· {s.questions}</span></span><span className="sx-mono">{pct(s.pct)}</span></li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The whole report: what to work on next, strengths, then every topic by section. */
export default function SkillGapReport({ report, audience, onPractice }: { report: SkillReport; audience: 'candidate' | 'recruiter'; onPractice?: (section: string) => void }) {
  const you = audience === 'candidate';
  if (!report.topics.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 p-10 text-center">
        <Target className="h-8 w-8 text-white/30" />
        <p className="max-w-md text-[.9rem] text-white/60">{you ? 'Finish an assessment to see your strengths and gaps by topic.' : 'No finished attempts with marked answers yet.'}</p>
      </div>
    );
  }
  const sections = [...new Set(report.topics.map((t) => t.section))];
  return (
    <div className="space-y-6">
      <p className="text-[.8rem] text-white/45">
        From {report.sessions} finished attempt{report.sessions === 1 ? '' : 's'}. {report.cohort
          ? <>The white tick on each bar is the average for {report.cohort}; a cohort figure is shown only when at least {report.minCohort} other students have answered that topic.</>
          : <>A comparison with classmates appears once at least {report.minCohort} other students at the same institution have results.</>}
      </p>

      <section>
        <h3 className="flex items-center gap-2 text-lg text-ivory"><Target className="h-4 w-4 text-signal-amber" /> {you ? 'Work on these next' : 'Weakest topics'}</h3>
        {report.gaps.length === 0 ? (
          <p className="mt-2 text-[.85rem] text-white/55">No clear gaps yet{report.topics.some((t) => t.questions < report.minQuestions) ? `: topics with fewer than ${report.minQuestions} questions are left out until there is more to go on` : ''}.</p>
        ) : (
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {report.gaps.map((g) => (
              <li key={g.key} className="flex flex-col rounded-2xl border border-signal-amber/20 bg-ink-900/70 p-5">
                <p className="sx-eyebrow text-[.6rem] text-white/40">{SECTION_TITLE[g.section] ?? g.sectionLabel}</p>
                <p className="mt-1 text-[1rem] text-ivory">{g.topic}</p>
                <p className="sx-mono mt-2 text-2xl font-semibold text-ivory">{pct(g.pct)}</p>
                <p className="text-[.75rem] text-white/45">{g.cohortPct !== null ? `${pct(g.cohortPct)} is the cohort average` : `${g.questions} questions answered`}</p>
                {g.focus.length > 0 && <p className="mt-3 text-[.78rem] text-white/60"><span className="text-white/40">Focus on </span>{g.focus.join(', ')}</p>}
                {you && g.practice && onPractice && (
                  <button onClick={() => onPractice(g.practice!)} className="mt-auto inline-flex items-center gap-1.5 self-start pt-4 text-[.8rem] text-volt hover:underline">Practise {SECTION_TITLE[g.practice]} <ArrowRight className="h-3.5 w-3.5" /></button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {report.strengths.length > 0 && (
        <section>
          <h3 className="flex items-center gap-2 text-lg text-ivory"><TrendingUp className="h-4 w-4 text-volt" /> Strengths</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {report.strengths.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-2 rounded-full border border-volt/25 bg-volt/[.05] px-3 py-1.5 text-[.8rem] text-ivory">
                <Sparkles className="h-3.5 w-3.5 text-volt" /> {s.topic} <span className="sx-mono text-volt">{pct(s.pct)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-4">
        <h3 className="text-lg text-ivory">Every topic</h3>
        {sections.map((sec) => (
          <div key={sec} className="rounded-2xl border border-white/[.08] bg-ink-900/70 px-5 py-3">
            <p className="sx-eyebrow pb-1 pt-2 text-[.62rem] text-white/45">{SECTION_TITLE[sec] ?? sec}</p>
            <ul>{report.topics.filter((t) => t.section === sec).map((t) => <TopicRow key={t.key} t={t} />)}</ul>
          </div>
        ))}
      </section>
    </div>
  );
}
