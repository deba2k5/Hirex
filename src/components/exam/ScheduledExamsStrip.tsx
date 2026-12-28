import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CalendarClock, CalendarPlus, CheckCircle2, Clock, FileText, Loader, Lock, Radio, RotateCcw, XCircle } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { countdown, examsApi, type CandidateExam } from '@/lib/scheduledExams';

interface Props {
  onSessionReady: (sessionId: string) => void;
  onOpenReport?: (sessionId: string) => void;
}

const fmtDay = (v: string) => new Date(v).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = (v: string) => new Date(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** The candidate's exams scheduled by the admin: countdown, then a Start button inside the window. */
const ScheduledExamsStrip = ({ onSessionReady, onOpenReport }: Props) => {
  const [exams, setExams] = useState<CandidateExam[] | null>(null);
  const [skew, setSkew] = useState(0); // server time minus browser time
  const [now, setNow] = useState(Date.now());
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refetchAt = useRef<number>(0);

  const load = useCallback(async () => {
    try {
      const t0 = Date.now();
      const r = await examsApi.mine();
      const rtt = Date.now() - t0;
      setSkew(new Date(r.serverNow).getTime() - (t0 + rtt / 2));
      setExams(r.exams);
    } catch {
      setExams((e) => e ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 30_000);
    const t2 = window.setInterval(() => setNow(Date.now()), 1000);
    // an exam published while the student was in another tab shows up as soon as they come back
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const serverNow = now + skew;

  // refresh right when an exam opens or closes, so the button appears on time
  useEffect(() => {
    if (!exams) return;
    const edges = exams.flatMap((e) => [+new Date(e.startAt), +new Date(e.endAt)]).filter((t) => t > serverNow && t - serverNow < 1500);
    if (edges.length && Date.now() > refetchAt.current) {
      refetchAt.current = Date.now() + 3000;
      window.setTimeout(() => void load(), 1600);
    }
  }, [serverNow, exams, load]);

  const start = async (exam: CandidateExam) => {
    setStarting(exam.id);
    setError('');
    try {
      const { sessionId } = await examsApi.start(exam.id);
      onSessionReady(sessionId);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not start the exam.');
      void load();
      setStarting(null);
    }
  };

  const addToCalendar = async (exam: CandidateExam) => {
    setError('');
    try {
      await examsApi.calendar(exam.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download the calendar event.');
    }
  };

  if (!exams || exams.length === 0) return null;

  // live first, then upcoming by start, then finished (latest first)
  const phaseOf = (e: CandidateExam) => {
    const s = +new Date(e.startAt);
    const end = +new Date(e.myEndAt ?? e.endAt);
    return serverNow < s ? 'upcoming' : serverNow < end ? 'live' : 'ended';
  };
  const ordered = [...exams].sort((a, b) => {
    const r = { live: 0, upcoming: 1, ended: 2 } as const;
    const pa = phaseOf(a);
    const pb = phaseOf(b);
    return r[pa] - r[pb] || (pa === 'ended' ? +new Date(b.startAt) - +new Date(a.startAt) : +new Date(a.startAt) - +new Date(b.startAt));
  });

  return (
    <section className="mt-12" aria-label="Scheduled exams">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-3 text-[.72rem] font-semibold uppercase tracking-[.28em] text-brand"><span className="h-px w-8 bg-brand/60" /> Scheduled for you</p>
          <h2 className="mt-2 font-display text-3xl text-ink">Your exams</h2>
        </div>
        <p className="hidden text-[.78rem] text-ink/65 sm:block">Times are shown in your time zone.</p>
      </div>
      {error && <div role="alert" className="mb-4 rounded-2xl border border-red-600/25 bg-red-500/10 px-5 py-3 text-sm text-red-800">{error}</div>}
      <div className="grid gap-4 md:grid-cols-2">
        {ordered.map((e, i) => {
          const phase = phaseOf(e);
          const s = +new Date(e.startAt);
          const end = +new Date(e.myEndAt ?? e.endAt);
          const st = e.attempt?.status;
          const done = st === 'submitted' || st === 'auto_submitted';
          const writing = st === 'in_progress' || st === 'abandoned';
          const lateClosed = !e.attempt && e.joinBy && serverNow > +new Date(e.joinBy);
          const busy = starting === e.id;
          const pct = phase === 'live' ? Math.min(100, ((serverNow - s) / (end - s)) * 100) : 0;
          return (
            <motion.article
              key={e.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className={`hirex-card relative overflow-hidden p-6 ${phase === 'live' && !done ? 'ring-1 ring-brand/50' : ''}`}
            >
              {phase === 'live' && !done && <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-brand via-brand-deep to-brand" />}
              <div className="flex items-start justify-between gap-3">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[.7rem] font-semibold ${
                  done ? 'border-emerald-600/25 bg-emerald-600/10 text-emerald-700'
                    : phase === 'live' ? 'border-brand/40 bg-brand/10 text-brand'
                      : phase === 'upcoming' ? 'border-ink/[.16] bg-paper-50 text-ink/75'
                        : 'border-ink/[.12] bg-white text-ink/65'}`}>
                  {done ? <><CheckCircle2 className="h-3 w-3" /> Submitted</> : phase === 'live' ? <><Radio className="h-3 w-3 animate-pulse" /> Live now</> : phase === 'upcoming' ? <><CalendarClock className="h-3 w-3" /> Scheduled</> : <><XCircle className="h-3 w-3" /> Missed</>}
                </span>
                <span className="text-[.72rem] text-ink/65">{e.examTypeLabel}</span>
              </div>
              <h3 className="mt-4 font-display text-[1.65rem] leading-tight text-ink">{e.title}</h3>
              <ul className="mt-3 space-y-1.5 text-[.83rem] text-ink/70">
                <li className="flex items-center gap-2"><CalendarClock className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> {fmtDay(e.startAt)}, {fmtTime(e.startAt)} – {fmtTime(e.myEndAt ?? e.endAt)}</li>
                <li className="flex items-center gap-2"><Clock className="h-3.5 w-3.5 text-brand" /> {e.durationMin} minutes · {e.questionCount} questions · {e.totalPoints} marks</li>
              </ul>
              {e.accommodation && (
                <div className="mt-3 rounded-xl border border-brand/30 bg-brand/[.06] p-3 text-[.8rem] leading-5 text-ink/80" role="note" aria-label="Your accommodation">
                  <p className="font-semibold text-brand">Your accommodation</p>
                  <ul className="mt-1 list-disc pl-5">
                    {e.accommodation.extraMinutes > 0 && <li>{e.accommodation.extraMinutes} minutes of extra time</li>}
                    {e.accommodation.breakMinutes > 0 && <li>Breaks of up to {e.accommodation.breakMinutes} minutes in total, added to your end time</li>}
                    {e.accommodation.assistiveTech && <li>Approved assistive technology: switching to it is not counted as a proctoring flag</li>}
                  </ul>
                  <p className="mt-1">Your exam ends at {fmtTime(e.myEndAt ?? e.endAt)}.{e.accommodation.note ? ` ${e.accommodation.note}` : ''}</p>
                </div>
              )}
              {e.notes && <p className="mt-3 rounded-xl border border-ink/[.09] bg-white p-3 text-[.78rem] leading-5 text-ink/65">{e.notes}</p>}

              {phase === 'live' && !done && (
                <div className="mt-4 h-1 overflow-hidden rounded-full bg-ink/[.06]"><div className="h-full bg-gradient-to-r from-brand to-brand-deep transition-all" style={{ width: `${pct}%` }} /></div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                {done ? (
                  <>
                    <p className="text-[.85rem] text-ink/70">{e.attempt?.pct != null ? <>Score <span className="font-display text-2xl text-ink">{e.attempt.pct}%</span></> : 'Being marked…'}</p>
                    {onOpenReport && e.attempt && <button onClick={() => onOpenReport(e.attempt!.sessionId)} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem]"><FileText className="h-4 w-4" /> Report</button>}
                  </>
                ) : phase === 'upcoming' ? (
                  <>
                    <p className="text-[.8rem] text-ink/65">Opens in <span className="font-mono text-lg text-ink">{countdown(s - serverNow)}</span></p>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => void addToCalendar(e)} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-[.82rem]" aria-label={`Add ${e.title} to your calendar`}><CalendarPlus className="h-4 w-4" /> Add to calendar</button>
                      <button disabled className="inline-flex h-11 items-center gap-2 rounded-full border border-ink/[.12] px-5 text-[.82rem] text-ink/65"><Lock className="h-4 w-4" aria-hidden="true" /> Opens at {fmtTime(e.startAt)}</button>
                    </div>
                  </>
                ) : phase === 'live' ? (
                  lateClosed ? (
                    <p className="text-[.83rem] text-red-800/80">Entry closed at {fmtTime(e.joinBy!)}.</p>
                  ) : (
                    <>
                      <p className="text-[.8rem] text-ink/65">Closes in <span className="font-mono text-lg text-ink">{countdown(end - serverNow)}</span></p>
                      <button onClick={() => void start(e)} disabled={starting !== null} className="lx-btn-gold group inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.88rem] disabled:opacity-50">
                        {busy ? <><Loader className="h-4 w-4 animate-spin" /> Opening…</> : writing ? <><RotateCcw className="h-4 w-4" /> Rejoin exam</> : <>Start exam <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></>}
                      </button>
                    </>
                  )
                ) : (
                  <p className="text-[.83rem] text-ink/65">This exam ended on {fmtDay(e.endAt)}.</p>
                )}
              </div>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
};

export default ScheduledExamsStrip;
