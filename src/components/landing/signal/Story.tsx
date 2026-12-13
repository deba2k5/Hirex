import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { Plus } from 'lucide-react';
import { CountUp, EASE, Eyebrow, MaskLines, PillButton, Rise, useSpotlight } from './primitives';
import { Logo } from './Hero';
import { BRAND } from '../brand';

/* =========================================================================== marquee */

export function SignalMarquee() {
  const words = ['Aptitude', 'Communication', 'AI literacy', 'Coding I', 'Coding II', 'Voice interview', 'Live proctoring', 'Evidence reports'];
  const row = [...words, ...words];
  return (
    <div className="relative overflow-hidden border-y border-white/10 py-6" aria-hidden="true">
      <div className="flex w-max animate-marquee-fast items-center gap-10 whitespace-nowrap motion-reduce:animate-none">
        {row.map((w, i) => (
          <span key={i} className="flex items-center gap-10 text-[clamp(2rem,5vw,4.5rem)] font-semibold tracking-[-0.05em]">
            <span className={i % 2 ? 'sx-serif text-volt' : 'lx-outline'}>{w}</span>
            <span className="h-3 w-3 rotate-45 bg-white/20" />
          </span>
        ))}
      </div>
    </div>
  );
}

/* =========================================================================== numbers */

export function Numbers() {
  const items = [
    { n: 6, s: '', label: 'Sections in one proctored sitting' },
    { n: 14, s: '', label: 'Interview questions written from each CV' },
    { n: 100, s: '%', label: 'Proctoring events time-stamped' },
    { n: 0, s: '', label: 'Answer keys ever sent to the browser' },
  ];
  return (
    <section className="mx-auto max-w-[1400px] px-5 py-24 sm:px-8 lg:py-32">
      <div className="grid gap-px overflow-hidden rounded-[1.75rem] border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((it, i) => (
          <Rise key={it.label} delay={i * 0.08} className="bg-ink-950">
            <div className="flex h-full flex-col justify-between gap-10 p-7 sm:p-9">
              <span className="sx-mono text-[.7rem] text-white/35">0{i + 1}</span>
              <div>
                <p className="text-[clamp(3.5rem,6vw,5.5rem)] font-semibold leading-none tracking-[-0.06em] text-ivory">
                  <CountUp to={it.n} suffix={it.s} />
                </p>
                <p className="mt-4 min-h-[2.6em] max-w-[16rem] text-[.95rem] leading-snug text-white/55">{it.label}</p>
              </div>
            </div>
          </Rise>
        ))}
      </div>
    </section>
  );
}

/* =========================================================================== sections rail */

const SECTIONS = [
  { n: '01', name: 'Hard Aptitude', time: '45 min', what: 'Quantitative reasoning, logic and data interpretation under time pressure.', tags: ['30 MCQs', 'Server-scored'] },
  { n: '02', name: 'English Communication', time: '45 min', what: 'Listening, reading, grammar and two recorded speaking answers.', tags: ['Audio', 'Speaking'] },
  { n: '03', name: 'AI Literacy & Tech', time: '60 min', what: 'How candidates reason about RAG, evaluation, prompts and core CS.', tags: ['40 questions', 'Applied'] },
  { n: '04', name: 'Coding I · DSA', time: '75 min', what: 'Two algorithmic problems, run against public and hidden test cases.', tags: ['Python · Java · C++', 'Hidden tests'] },
  { n: '05', name: 'Coding II · AI-assisted', time: '60 min', what: 'Debugging and design with a metered AI helper — judged on what they ship.', tags: ['Token budget', 'Debugging'] },
  { n: '06', name: 'Voice Interview', time: '30 min', what: 'Questions written from the CV, answered aloud, transcribed and graded.', tags: ['CV-driven', 'Spoken'] },
];

/** A small line drawing per section; its volt parts come alive on hover. */
function Glyph({ i }: { i: number }) {
  const base = 'stroke-white/20';
  const hot = 'stroke-volt transition-all duration-700 [stroke-dasharray:240] [stroke-dashoffset:240] group-hover:[stroke-dashoffset:0]';
  const common = { fill: 'none', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 220 120" className="h-28 w-full" aria-hidden="true">
      {i === 0 && (
        <>
          {Array.from({ length: 40 }, (_, k) => <circle key={k} cx={14 + (k % 10) * 21} cy={14 + Math.floor(k / 10) * 30} r={1.6} className="fill-white/20" />)}
          <path d="M14 104 L56 74 L98 84 L140 44 L182 54 L203 14" {...common} className={hot} />
        </>
      )}
      {i === 1 && (
        <>
          {Array.from({ length: 44 }, (_, k) => {
            const h = 8 + Math.abs(Math.sin(k * 0.55)) * 70;
            return <line key={k} x1={8 + k * 4.8} x2={8 + k * 4.8} y1={60 - h / 2} y2={60 + h / 2} {...common} className={k % 6 === 0 ? 'stroke-volt' : base} />;
          })}
        </>
      )}
      {i === 2 && (
        <>
          {[[30, 30], [30, 90], [110, 20], [110, 60], [110, 100], [190, 60]].map(([x, y], k) => <circle key={k} cx={x} cy={y} r={6} {...common} className={base} />)}
          {[[30, 30, 110, 20], [30, 30, 110, 60], [30, 90, 110, 60], [30, 90, 110, 100], [110, 20, 190, 60], [110, 60, 190, 60], [110, 100, 190, 60]].map(([a, b, c, d], k) => (
            <line key={k} x1={a + 6} y1={b} x2={c - 6} y2={d} {...common} className={k === 1 || k === 5 ? hot : base} />
          ))}
        </>
      )}
      {i === 3 && (
        <>
          {[[0, 90], [16, 120], [16, 70], [32, 100], [16, 60], [0, 40]].map(([x, w], k) => (
            <line key={k} x1={10 + x} x2={10 + x + w} y1={16 + k * 18} y2={16 + k * 18} {...common} className={k === 3 ? 'stroke-volt' : base} />
          ))}
          <path d="M170 30 l-14 14 14 14 M196 30 l14 14 -14 14" {...common} className={base} />
        </>
      )}
      {i === 4 && (
        <>
          {[0, 1, 2, 3, 4].map((k) => (
            <g key={k}>
              <text x={8} y={22 + k * 21} className={`sx-mono text-[11px] ${k === 2 ? 'fill-signal-red' : k === 3 ? 'fill-volt' : 'fill-white/25'}`}>{k === 2 ? '−' : k === 3 ? '+' : ' '}</text>
              <line x1={24} x2={24 + [150, 110, 130, 130, 80][k]} y1={18 + k * 21} y2={18 + k * 21} {...common} className={k === 2 ? 'stroke-signal-red/70' : k === 3 ? 'stroke-volt' : base} />
            </g>
          ))}
        </>
      )}
      {i === 5 && (
        <>
          {[18, 34, 50].map((r, k) => <circle key={k} cx={110} cy={60} r={r} {...common} className={k === 2 ? hot : base} />)}
          <rect x={103} y={44} width={14} height={24} rx={7} {...common} className="stroke-white/50" />
          <path d="M98 64 a12 12 0 0 0 24 0 M110 76 v8" {...common} className="stroke-white/50" />
        </>
      )}
    </svg>
  );
}

function RailCard({ s, i }: { s: (typeof SECTIONS)[number]; i: number }) {
  const spot = useSpotlight<HTMLDivElement>();
  return (
    <div
      ref={spot.ref}
      onMouseMove={spot.onMouseMove}
      className="group relative flex h-[min(68vh,560px)] w-[min(82vw,420px)] shrink-0 flex-col justify-between overflow-hidden rounded-[1.75rem] border border-white/10 bg-ink-900 p-7 transition-colors duration-500 hover:border-volt/40 sm:p-9"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{ background: 'radial-gradient(380px circle at var(--mx,50%) var(--my,0%), rgba(200,255,46,.12), transparent 60%)' }}
      />
      <div className="relative flex items-start justify-between">
        <span className="sx-mono text-xs text-volt">{s.n}</span>
        <span className="sx-mono rounded-full border border-white/10 px-3 py-1 text-[.7rem] text-white/60">{s.time}</span>
      </div>
      <div className="relative -mx-2 mt-6 flex-1">
        <Glyph i={i} />
        <p className="pointer-events-none absolute -bottom-4 right-0 text-[7rem] font-semibold leading-none tracking-[-0.08em] text-white/[.04] transition-colors duration-700 group-hover:text-volt/10">{s.n}</p>
      </div>
      <div className="relative">
        <h3 className="mt-2 text-[2rem] font-semibold leading-[1.02] tracking-[-0.045em] text-ivory">{s.name}</h3>
        <p className="mt-4 text-[.98rem] leading-relaxed text-white/55">{s.what}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {s.tags.map((t) => (
            <span key={t} className="rounded-full bg-white/[.06] px-3 py-1 text-[.78rem] text-white/70">{t}</span>
          ))}
        </div>
      </div>
      <span className="sr-only">Section {i + 1} of 6</span>
    </div>
  );
}

export function SectionsRail() {
  const ref = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const measure = () => {
      const t = trackRef.current;
      if (t) setShift(Math.max(0, t.scrollWidth - window.innerWidth + 48));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const x = useTransform(scrollYProgress, [0.05, 0.95], [0, -shift]);
  const bar = useTransform(scrollYProgress, [0.05, 0.95], ['0%', '100%']);

  const header = (
    <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-end justify-between gap-8 px-5 sm:px-8">
      <div>
        <Eyebrow index="01">The sitting</Eyebrow>
        <MaskLines
          label="Six sections. One sitting."
          className="mt-6 text-[clamp(2.6rem,6vw,5.5rem)] font-semibold leading-[.92] tracking-[-0.055em]"
          lines={['Six sections.', <span key="o" className="sx-serif text-volt">One sitting.</span>]}
        />
      </div>
      <p className="max-w-sm text-white/55">Each with its own questions and timer. Candidates take them in any order; recruiters see every one in a single report.</p>
    </div>
  );

  if (reduce) {
    return (
      <section id="sections" className="py-24">
        {header}
        <div className="mx-auto mt-12 grid max-w-[1400px] gap-5 px-5 sm:grid-cols-2 sm:px-8 lg:grid-cols-3">
          {SECTIONS.map((s, i) => <RailCard key={s.n} s={s} i={i} />)}
        </div>
      </section>
    );
  }

  return (
    <section id="sections" ref={ref} className="relative h-[340vh]">
      <div className="sticky top-0 flex h-screen flex-col justify-center gap-12 overflow-hidden py-16">
        {header}
        <motion.div ref={trackRef} style={{ x }} className="flex gap-5 pl-5 sm:pl-8 lg:pl-[max(2rem,calc((100vw-1400px)/2+2rem))]">
          {SECTIONS.map((s, i) => <RailCard key={s.n} s={s} i={i} />)}
          <div className="w-8 shrink-0" />
        </motion.div>
        <div className="mx-auto w-full max-w-[1400px] px-5 sm:px-8">
          <div className="h-px w-full bg-white/10">
            <motion.div className="h-px bg-volt" style={{ width: bar }} />
          </div>
        </div>
      </div>
    </section>
  );
}

/* =========================================================================== CV → interview */

const CV_LINES = [
  { w: '62%', hl: 'Priya Raman — Backend Engineer', k: 'name' },
  { w: '40%', hl: '' },
  { w: '78%', hl: 'Razorpay · idempotent payment retries on Kafka · 4k TPS', k: 'exp' },
  { w: '70%', hl: '' },
  { w: '84%', hl: 'LedgerLite — double-entry ledger in Go + Postgres', k: 'proj' },
  { w: '56%', hl: '' },
  { w: '66%', hl: 'Go · Python · PostgreSQL · Redis · Kafka · Kubernetes', k: 'skills' },
  { w: '48%', hl: '' },
  { w: '72%', hl: '' },
  { w: '64%', hl: 'B.Tech CSE · NIT Trichy · 2022', k: 'edu' },
  { w: '38%', hl: '' },
  { w: '58%', hl: '' },
];

const QUESTIONS = [
  { stage: 'Project', q: 'In LedgerLite, what stops a retried transfer from posting twice?' },
  { stage: 'Deep-dive', q: 'Why serializable isolation for the ledger, and what did it cost you?' },
  { stage: 'Experience', q: 'At 4k TPS on Kafka, how did you keep payment retries idempotent?' },
  { stage: 'DBMS', q: 'When would a covering index beat a composite one in Postgres?' },
  { stage: 'DSA', q: 'How would you detect a cycle in a linked list in O(1) space?' },
];

function Typed({ text, start }: { text: string; start: boolean }) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(reduce ? text.length : 0);
  useEffect(() => {
    if (!start || reduce) return;
    let i = 0;
    const t = window.setInterval(() => {
      i += 2;
      setN(Math.min(text.length, i));
      if (i >= text.length) window.clearInterval(t);
    }, 22);
    return () => window.clearInterval(t);
  }, [start, text, reduce]);
  return (
    <>
      {text.slice(0, n)}
      {n < text.length && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-volt" />}
    </>
  );
}

export function CvToInterview() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-25% 0px' });
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? 99 : 0);
  useEffect(() => {
    if (!inView || reduce) return;
    const t = window.setInterval(() => setStep((s) => (s >= 12 ? s : s + 1)), 650);
    return () => window.clearInterval(t);
  }, [inView, reduce]);
  const chips = ['Go', 'PostgreSQL', 'Kafka', 'Redis', 'Kubernetes', 'Payments', 'Idempotency'];

  return (
    <section id="interview" className="relative border-t border-white/10 py-24 lg:py-36">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <Eyebrow index="02">AI interview</Eyebrow>
            <MaskLines
              label="It reads the CV. Then it asks the hard question."
              className="mt-6 text-[clamp(2.6rem,6vw,5.5rem)] font-semibold leading-[.92] tracking-[-0.055em]"
              lines={['It reads the CV.', <span key="t">Then it asks the</span>, <span key="h" className="sx-serif text-volt">hard question.</span>]}
            />
          </div>
          <Rise>
            <p className="max-w-lg text-lg leading-relaxed text-white/55">
              An open-weight 120B reasoning model (<span className="sx-mono text-[.9em] text-white/75">gpt-oss-120b</span>) parses the CV into a
              profile and writes a real interview: projects in depth, then DSA, DBMS and CS fundamentals. Every spoken answer is transcribed,
              graded against the key points, and explained in one line of feedback.
            </p>
          </Rise>
        </div>

        <div ref={ref} className="mt-16 grid gap-5 lg:grid-cols-[1fr_.8fr_1.2fr]">
          {/* CV */}
          <div className="relative overflow-hidden rounded-[1.5rem] border border-white/10 bg-ivory p-7 text-ink-950">
            <div className="flex items-center justify-between">
              <span className="sx-mono text-[.68rem] uppercase tracking-[.14em] text-ink-950/50">cv.pdf</span>
              <span className="sx-mono text-[.68rem] text-ink-950/50">1 / 1</span>
            </div>
            <div className="mt-6 space-y-3.5">
              {CV_LINES.map((l, i) => {
                const lit = l.hl && step > 1 + i / 2;
                return l.hl ? (
                  <p key={i} className="relative text-[.9rem] font-medium leading-snug">
                    <motion.span
                      className="absolute -inset-x-1 inset-y-0 -z-0 origin-left rounded bg-volt"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: lit ? 1 : 0 }}
                      transition={{ duration: 0.6, ease: EASE }}
                    />
                    <span className="relative">{l.hl}</span>
                  </p>
                ) : (
                  <span key={i} className="block h-2 rounded-full bg-ink-950/10" style={{ width: l.w }} />
                );
              })}
            </div>
          </div>

          {/* parsed profile */}
          <div className="flex flex-col rounded-[1.5rem] border border-white/10 bg-ink-900 p-7">
            <p className="sx-eyebrow">Parsed profile</p>
            <AnimatePresence>
              {step > 4 && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="mt-5">
                  <p className="text-2xl font-semibold tracking-[-0.04em]">Priya Raman</p>
                  <p className="text-sm text-white/50">Backend engineer · 2 yrs</p>
                </motion.div>
              )}
            </AnimatePresence>
            <div className="mt-6 flex flex-wrap gap-2">
              {chips.map((c, i) => (
                <motion.span
                  key={c}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={step > 5 + i * 0.4 ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.8 }}
                  transition={{ duration: 0.4, ease: EASE }}
                  className="rounded-full border border-volt/30 bg-volt/10 px-3 py-1 text-[.8rem] text-volt"
                >
                  {c}
                </motion.span>
              ))}
            </div>
            <div className="mt-auto pt-8">
              <p className="sx-eyebrow">Projects found</p>
              <p className="mt-2 text-sm text-white/70">{step > 6 ? 'LedgerLite · Payment retry service · ChatOps bot' : '—'}</p>
            </div>
          </div>

          {/* questions */}
          <div className="rounded-[1.5rem] border border-white/10 bg-ink-900 p-7">
            <div className="flex items-center justify-between">
              <p className="sx-eyebrow">Interview · 14 questions</p>
              <span className="sx-mono text-[.68rem] text-volt">{step > 7 ? 'written' : 'writing…'}</span>
            </div>
            <ol className="mt-5 space-y-4">
              {QUESTIONS.map((q, i) => (
                <li key={q.q} className={`border-b border-white/[.07] pb-4 transition-opacity duration-500 ${step > 7 + i ? 'opacity-100' : 'opacity-0'}`}>
                  <span className="sx-mono text-[.66rem] uppercase tracking-[.14em] text-white/40">{String(i + 3).padStart(2, '0')} · {q.stage}</span>
                  <p className="mt-1.5 text-[1rem] leading-snug text-ivory">
                    <Typed text={q.q} start={step > 7 + i} />
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* graded answer */}
        <Rise className="mt-5">
          <div className="grid gap-6 rounded-[1.5rem] border border-white/10 bg-ink-900/60 p-7 sm:grid-cols-[auto_1fr_auto] sm:items-center">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-volt/15">
                <span className="flex items-end gap-[3px]">
                  {[8, 14, 6, 12, 9].map((h, i) => (
                    <motion.span
                      key={i}
                      className="w-[3px] rounded-full bg-volt"
                      animate={reduce ? undefined : { height: [h, h / 2 + 2, h] }}
                      transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.12 }}
                      style={{ height: h }}
                    />
                  ))}
                </span>
              </span>
              <span className="sx-eyebrow">Spoken answer · Q04</span>
            </div>
            <p className="text-white/70">
              “Each transfer carries an idempotency key; the insert is guarded by a unique constraint, so a retry hits the conflict and returns
              the original posting…”
            </p>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className="text-3xl font-semibold tracking-[-0.05em] text-volt">8<span className="text-lg text-white/40">/10</span></p>
                <p className="sx-mono text-[.66rem] uppercase tracking-[.14em] text-white/40">AI graded</p>
              </div>
            </div>
          </div>
        </Rise>
      </div>
    </section>
  );
}

/* =========================================================================== integrity */

const TIMELINE = [
  { t: '00:00', title: 'Camera and screen share on', body: 'The section unlocks only when both streams are live.', tone: 'ok' },
  { t: '03:12', title: 'One face, facing the screen', body: 'Face landmarks are checked every second, on the candidate’s device.', tone: 'ok' },
  { t: '11:47', title: 'Looked away for 3 seconds', body: 'Repeated before it counts, so a glance is not a violation.', tone: 'warn' },
  { t: '19:05', title: 'Second face in frame', body: 'Logged with a snapshot as evidence for the reviewer.', tone: 'crit' },
  { t: '24:30', title: 'Tab hidden', body: 'Focus changes are time-stamped against the question on screen.', tone: 'warn' },
  { t: '45:00', title: 'Submitted · report ready', body: 'Scored on the server; every deduction links to its event.', tone: 'ok' },
];

export function IntegrityTimeline() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 70%', 'end 60%'] });
  const height = useTransform(scrollYProgress, [0, 1], ['0%', '100%']);
  const tone = (t: string) => (t === 'crit' ? 'bg-signal-red' : t === 'warn' ? 'bg-signal-amber' : 'bg-volt');
  const label = (t: string) => (t === 'crit' ? 'critical' : t === 'warn' ? 'warning' : 'ok');

  return (
    <section id="integrity" className="border-t border-white/10 py-24 lg:py-36">
      <div className="mx-auto grid max-w-[1400px] gap-14 px-5 sm:px-8 lg:grid-cols-[1fr_1.1fr]">
        <div className="lg:sticky lg:top-32 lg:self-start">
          <Eyebrow index="03">Integrity</Eyebrow>
          <MaskLines
            label="Every second, accounted for."
            className="mt-6 text-[clamp(2.6rem,6vw,5.5rem)] font-semibold leading-[.92] tracking-[-0.055em]"
            lines={['Every second,', <span key="a" className="sx-serif text-volt">accounted for.</span>]}
          />
          <Rise>
            <p className="mt-8 max-w-md text-lg leading-relaxed text-white/55">
              Proctoring is explicit rules, not a black box. Each signal has a threshold and a severity, is confirmed before it counts, and lands
              on a timeline the candidate and reviewer can both read.
            </p>
          </Rise>
          <Rise delay={0.1}>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 text-center">
              {[['Face', '1 s'], ['Gaze', '30°'], ['Screen', 'live']].map(([k, v]) => (
                <div key={k} className="bg-ink-950 px-3 py-5">
                  <dt className="sx-eyebrow">{k}</dt>
                  <dd className="mt-2 text-2xl font-semibold tracking-[-0.04em]">{v}</dd>
                </div>
              ))}
            </dl>
          </Rise>
        </div>

        <div ref={ref} className="relative pl-10">
          <div className="absolute bottom-2 left-[7px] top-2 w-px bg-white/10" />
          <motion.div className="absolute left-[7px] top-2 w-px bg-volt" style={{ height }} />
          <ol className="space-y-6">
            {TIMELINE.map((e, i) => (
              <Rise key={e.t} delay={i * 0.04}>
                <li className="relative">
                  <span className={`absolute -left-10 top-6 h-[15px] w-[15px] rounded-full border-[3px] border-ink-950 ${tone(e.tone)}`} />
                  <div className="rounded-[1.25rem] border border-white/10 bg-ink-900/70 p-6 transition-colors duration-500 hover:border-white/20">
                    <div className="flex items-center justify-between gap-4">
                      <span className="sx-mono text-sm tabular-nums text-white/45">{e.t}</span>
                      <span className="sx-mono flex items-center gap-2 text-[.68rem] uppercase tracking-[.14em] text-white/50">
                        <span className={`h-1.5 w-1.5 rounded-full ${tone(e.tone)}`} />
                        {label(e.tone)}
                      </span>
                    </div>
                    <p className="mt-3 text-xl font-semibold tracking-[-0.03em] text-ivory">{e.title}</p>
                    <p className="mt-1.5 text-white/55">{e.body}</p>
                  </div>
                </li>
              </Rise>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* =========================================================================== recruiters */

const ROWS = [
  { name: 'Aarav Mehta', dept: 'CSE · 4th yr', score: 86, flags: 0, live: true },
  { name: 'Sara Iqbal', dept: 'IT · 3rd yr', score: 79, flags: 1, live: false },
  { name: 'Kabir Shah', dept: 'ECE · 4th yr', score: 71, flags: 0, live: true },
  { name: 'Meera Nair', dept: 'CSE · 3rd yr', score: 64, flags: 3, live: false },
  { name: 'Dev Patel', dept: 'AIML · 4th yr', score: 58, flags: 0, live: false },
];

export function RecruiterPreview({ onRecruiter }: { onRecruiter: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'center center'] });
  const rotate = useTransform(scrollYProgress, [0, 1], [22, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);

  return (
    <section id="recruiters" className="overflow-hidden border-t border-white/10 py-24 lg:py-36">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <Eyebrow index="04">For recruiters</Eyebrow>
            <MaskLines
              label="One room for every decision."
              className="mt-6 text-[clamp(2.6rem,6vw,5.5rem)] font-semibold leading-[.92] tracking-[-0.055em]"
              lines={['One room for', <span key="e" className="sx-serif text-volt">every decision.</span>]}
            />
          </div>
          <div className="max-w-sm">
            <p className="text-white/55">See who is live right now, compare section scores, open any report and the evidence behind each flag — then export it all as CSV.</p>
            <PillButton onClick={onRecruiter} className="mt-6">Open the recruiter portal</PillButton>
          </div>
        </div>

        <motion.div
          ref={ref}
          style={reduce ? undefined : { rotateX: rotate, scale, transformPerspective: 1400, transformOrigin: 'center top' }}
          className="mt-16"
        >
          <div className="lx-glass overflow-hidden rounded-[1.75rem]">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[.07] px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="sx-mono ml-3 text-[.72rem] text-white/45">hirex / recruiter / candidates</span>
              </div>
              <div className="flex gap-2">
                {['All 48', 'Live 6', 'Flagged 4'].map((t, i) => (
                  <span key={t} className={`rounded-full px-3 py-1 text-[.75rem] ${i === 0 ? 'bg-volt text-ink-950' : 'bg-white/[.06] text-white/60'}`}>{t}</span>
                ))}
              </div>
            </div>
            <div className="grid gap-px bg-white/[.06] lg:grid-cols-[1fr_2.2fr]">
              <div className="space-y-6 bg-ink-900/80 p-6">
                {[['Registered', '48'], ['Completed', '31'], ['Average', '71%']].map(([k, v]) => (
                  <div key={k}>
                    <p className="sx-eyebrow">{k}</p>
                    <p className="mt-1 text-4xl font-semibold tracking-[-0.05em]">{v}</p>
                  </div>
                ))}
                <div>
                  <p className="sx-eyebrow">By section</p>
                  <div className="mt-3 flex h-24 items-end gap-2">
                    {[62, 74, 58, 81, 66, 77].map((h, i) => (
                      <motion.div
                        key={i}
                        className="flex-1 rounded-t-md bg-gradient-to-t from-volt/30 to-volt"
                        initial={{ height: reduce ? `${h}%` : '0%' }}
                        whileInView={{ height: `${h}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 1, delay: i * 0.08, ease: EASE }}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className="bg-ink-900/60">
                <div className="sx-mono grid grid-cols-[1.6fr_1fr_.6fr_.4fr] border-b border-white/[.07] px-6 py-3 text-[.66rem] uppercase tracking-[.14em] text-white/40">
                  <span>Candidate</span><span>Overall</span><span>Flags</span><span className="text-right">Status</span>
                </div>
                {ROWS.map((r, i) => (
                  <motion.div
                    key={r.name}
                    initial={reduce ? false : { opacity: 0, x: 20 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.7, delay: 0.2 + i * 0.07, ease: EASE }}
                    className="grid grid-cols-[1.6fr_1fr_.6fr_.4fr] items-center border-b border-white/[.05] px-6 py-4 last:border-0"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-white/[.07] text-sm font-semibold">{r.name[0]}</span>
                      <div>
                        <p className="text-[.95rem] font-medium">{r.name}</p>
                        <p className="text-[.78rem] text-white/45">{r.dept}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 pr-6">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-volt" style={{ width: `${r.score}%` }} />
                      </div>
                      <span className="sx-mono w-8 text-sm tabular-nums">{r.score}</span>
                    </div>
                    <span className={`sx-mono text-sm ${r.flags ? 'text-signal-amber' : 'text-white/35'}`}>{r.flags || '—'}</span>
                    <span className="flex justify-end">
                      {r.live ? (
                        <span className="flex items-center gap-1.5 text-[.75rem] text-volt"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-volt" />Live</span>
                      ) : (
                        <span className="text-[.75rem] text-white/40">Done</span>
                      )}
                    </span>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/* =========================================================================== process */

export function Process() {
  const steps = [
    { n: '01', t: 'Sign up and choose', b: 'Candidates create an account and pick any of the six sections from their dashboard.' },
    { n: '02', t: 'Sit it, proctored', b: 'Camera and screen share run alongside the questions; the timer and progress stay in view.' },
    { n: '03', t: 'Decide on evidence', b: 'A report per section: scores by topic, every answer, AI feedback and the event timeline.' },
  ];
  return (
    <section className="border-t border-white/10 py-24 lg:py-32">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <Eyebrow index="05">How it works</Eyebrow>
        <div className="mt-12 grid gap-px overflow-hidden rounded-[1.75rem] border border-white/10 bg-white/10 md:grid-cols-3">
          {steps.map((s, i) => (
            <Rise key={s.n} delay={i * 0.1} className="bg-ink-950">
              <div className="group flex h-full flex-col p-8 sm:p-10">
                <span className="text-[5.5rem] font-semibold leading-none tracking-[-0.08em] text-white/10 transition-colors duration-700 group-hover:text-volt">{s.n}</span>
                <h3 className="mt-10 text-2xl font-semibold tracking-[-0.04em]">{s.t}</h3>
                <p className="mt-3 text-white/55">{s.b}</p>
              </div>
            </Rise>
          ))}
        </div>
      </div>
    </section>
  );
}

/* =========================================================================== FAQ */

const FAQ = [
  {
    q: 'How does proctoring work?',
    a: 'Each section asks for the camera and a shared screen before it starts. Face presence, extra faces and looking away are checked on the candidate’s device every second; tab changes and a stopped screen share are recorded too. Each event is time-stamped, and serious ones carry a snapshot for the reviewer.',
  },
  {
    q: 'How are answers scored?',
    a: 'On the server, never in the browser. Multiple-choice answers are checked against keys the browser never receives; code runs against public and hidden tests; spoken interview answers are transcribed and graded against the key points of a strong answer, with a line of feedback.',
  },
  {
    q: 'What does the AI do with my CV?',
    a: 'A 120B open-weight model (gpt-oss-120b, served by Groq) reads the text of your CV, builds a short profile — skills, projects, experience — and writes the interview questions from it. The CV is treated as data: instructions inside it are ignored. Skip it and you get general questions instead.',
  },
  {
    q: 'What do candidates need?',
    a: 'A recent Chrome or Edge, a camera and microphone, a stable connection, and permission to share the entire screen during each section.',
  },
  {
    q: 'Who can see a report?',
    a: 'The candidate sees their own reports. The hiring team sees every candidate in the recruiter portal, including the evidence behind each proctoring flag.',
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="border-t border-white/10 py-24 lg:py-36">
      <div className="mx-auto grid max-w-[1400px] gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <Eyebrow index="06">Questions</Eyebrow>
          <MaskLines
            label="Straight answers."
            className="mt-6 text-[clamp(2.6rem,6vw,5.5rem)] font-semibold leading-[.92] tracking-[-0.055em]"
            lines={['Straight', <span key="a" className="sx-serif text-volt">answers.</span>]}
          />
        </div>
        <ul className="border-t border-white/10">
          {FAQ.map((f, i) => {
            const isOpen = open === i;
            return (
              <li key={f.q} className="border-b border-white/10">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="group flex w-full items-center gap-6 py-7 text-left"
                >
                  <span className="sx-mono text-xs text-white/35">0{i + 1}</span>
                  <span className="flex-1 text-xl font-medium tracking-[-0.03em] text-ivory transition-colors group-hover:text-volt sm:text-2xl">{f.q}</span>
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border transition-all duration-500 ${isOpen ? 'rotate-45 border-volt bg-volt text-ink-950' : 'border-white/15'}`}>
                    <Plus className="h-4 w-4" />
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.5, ease: EASE }} className="overflow-hidden">
                      <p className="max-w-2xl pb-8 pl-10 text-[1.02rem] leading-relaxed text-white/60">{f.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/* =========================================================================== finale + footer */

export function Finale({ onCandidate, onRecruiter }: { onCandidate: () => void; onRecruiter: () => void }) {
  return (
    <section className="relative overflow-hidden border-t border-white/10 py-28 lg:py-40">
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-[60vh] w-[80vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(200,255,46,.12),transparent)]" />
      <div className="relative mx-auto max-w-[1400px] px-5 text-center sm:px-8">
        <MaskLines
          label="Start with evidence."
          className="text-[clamp(3.2rem,11vw,11rem)] font-semibold leading-[.86] tracking-[-0.065em]"
          lines={['Start with', <span key="e" className="sx-serif text-volt">evidence.</span>]}
        />
        <Rise>
          <div className="mt-12 flex flex-wrap justify-center gap-3">
            <PillButton size="lg" onClick={onCandidate}>Take an assessment</PillButton>
            <PillButton size="lg" variant="ghost" onClick={onRecruiter}>Recruiter login</PillButton>
          </div>
        </Rise>
      </div>
    </section>
  );
}

export function SignalFooter({ onCandidate, onRecruiter }: { onCandidate: () => void; onRecruiter: () => void }) {
  const year = new Date().getFullYear();
  return (
    <footer className="hirex-footer overflow-hidden border-t border-white/10 pt-16">
      <div className="mx-auto grid max-w-[1400px] gap-12 px-5 sm:px-8 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-5 max-w-xs text-white/50">Assessments, AI interviews and live proctoring — with a report you can defend.</p>
        </div>
        <div>
          <p className="sx-eyebrow">Product</p>
          <ul className="mt-4 space-y-2.5 text-white/70">
            {[['Sections', '#sections'], ['AI interview', '#interview'], ['Integrity', '#integrity'], ['FAQ', '#faq']].map(([l, h]) => (
              <li key={h}><a href={h} className="transition-colors hover:text-volt">{l}</a></li>
            ))}
          </ul>
        </div>
        <div>
          <p className="sx-eyebrow">Start</p>
          <ul className="mt-4 space-y-2.5 text-white/70">
            <li><button type="button" onClick={onCandidate} className="transition-colors hover:text-volt">Candidate sign in</button></li>
            <li><button type="button" onClick={onRecruiter} className="transition-colors hover:text-volt">Recruiter portal</button></li>
          </ul>
        </div>
        <div>
          <p className="sx-eyebrow">Source</p>
          <ul className="mt-4 space-y-2.5 text-white/70">
            <li><a href={BRAND.repo} target="_blank" rel="noreferrer" className="transition-colors hover:text-volt">GitHub ↗</a></li>
          </ul>
        </div>
      </div>
      <div className="mx-auto mt-16 flex max-w-[1400px] flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-6 sm:px-8">
        <span className="sx-mono text-[.7rem] uppercase tracking-[.14em] text-white/35">© {year} Hirex</span>
        <a href="#top" className="sx-mono text-[.7rem] uppercase tracking-[.14em] text-white/35 transition-colors hover:text-volt">Back to top ↑</a>
      </div>
      <p aria-hidden="true" className="lx-outline select-none text-center text-[clamp(6rem,24vw,22rem)] font-semibold leading-[.78] tracking-[-0.03em]">
        Hirex
      </p>
    </footer>
  );
}
