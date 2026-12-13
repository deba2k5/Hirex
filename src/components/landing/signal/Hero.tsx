import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import { BrandMark } from '../brand';
import { EASE, Magnet, MaskLines, PillButton } from './primitives';

interface Props {
  onCandidate: () => void;
  onRecruiter: () => void;
}

const LINKS = [
  ['Sections', '#sections'],
  ['AI interview', '#interview'],
  ['Integrity', '#integrity'],
  ['Recruiters', '#recruiters'],
  ['FAQ', '#faq'],
] as const;

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark className="h-8 w-8" />
      <span className="text-[1.35rem] font-semibold tracking-[-0.04em] text-ivory">
        Hire<span className="sx-serif text-[1.5rem] text-volt">x</span>
      </span>
    </span>
  );
}

/* --------------------------------------------------------------------------- nav */

export function SignalNav({ onCandidate, onRecruiter }: Props) {
  const { scrollY } = useScroll();
  const [compact, setCompact] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => {
    const prev = scrollY.getPrevious() ?? 0;
    setCompact(y > 40);
    setHidden(y > 600 && y > prev && !open);
  });
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  return (
    <>
      <motion.header
        initial={false}
        animate={{ y: hidden ? -110 : 0 }}
        transition={{ duration: 0.6, ease: EASE }}
        className="fixed inset-x-0 top-0 z-50 px-4 pt-4 sm:px-6"
      >
        <nav
          aria-label="Main"
          className={`mx-auto flex max-w-[1400px] items-center justify-between rounded-full border px-3 py-2 pl-4 transition-all duration-500 ${
            compact ? 'border-white/10 bg-ink-950/70 shadow-[0_20px_60px_-30px_rgba(0,0,0,.9)] backdrop-blur-xl' : 'border-transparent bg-transparent'
          }`}
        >
          <a href="#top" aria-label="Hirex home" className="rounded-full">
            <Logo />
          </a>
          <ul className="hidden items-center gap-1 lg:flex">
            {LINKS.map(([label, href]) => (
              <li key={href}>
                <a href={href} className="group relative block rounded-full px-4 py-2 text-[.88rem] text-white/60 transition-colors hover:text-ivory">
                  <span className="relative">
                    {label}
                    <span className="absolute -bottom-0.5 left-0 h-px w-full origin-right scale-x-0 bg-volt transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)] group-hover:origin-left group-hover:scale-x-100" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onRecruiter} className="hidden rounded-full px-4 py-2 text-[.88rem] text-white/70 transition-colors hover:text-ivory sm:block">
              Recruiter login
            </button>
            <PillButton onClick={onCandidate} className="hidden sm:inline-flex">Take an assessment</PillButton>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-ivory lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </nav>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-[60] flex flex-col bg-ink-950 px-6 pb-10 pt-6"
            initial={{ clipPath: 'inset(0 0 100% 0)' }}
            animate={{ clipPath: 'inset(0 0 0% 0)' }}
            exit={{ clipPath: 'inset(0 0 100% 0)' }}
            transition={{ duration: 0.7, ease: EASE }}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <div className="flex items-center justify-between">
              <Logo />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="grid h-11 w-11 place-items-center rounded-full border border-white/15">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="mt-14 flex-1 space-y-1">
              {LINKS.map(([label, href], i) => (
                <motion.li key={href} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 + i * 0.06, duration: 0.7, ease: EASE }}>
                  <a href={href} onClick={() => setOpen(false)} className="flex items-baseline gap-4 border-b border-white/10 py-4 text-4xl font-semibold tracking-[-0.04em]">
                    <span className="sx-mono text-xs text-volt">0{i + 1}</span>
                    {label}
                  </a>
                </motion.li>
              ))}
            </ul>
            <div className="grid gap-3">
              <PillButton size="lg" onClick={() => { setOpen(false); onCandidate(); }} className="justify-center">Take an assessment</PillButton>
              <PillButton size="lg" variant="ghost" onClick={() => { setOpen(false); onRecruiter(); }} className="justify-center">Recruiter login</PillButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/* --------------------------------------------------------------------------- console */

/** Points of a stylised face mesh (an oval of landmarks plus eyes, nose and mouth). */
function useMesh() {
  return useMemo(() => {
    const pts: [number, number][] = [];
    for (let ring = 0; ring < 5; ring++) {
      const rx = 64 - ring * 11;
      const ry = 84 - ring * 14;
      const n = 26 - ring * 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push([120 + Math.cos(a) * rx, 112 + Math.sin(a) * ry]);
      }
    }
    for (const [cx, cy] of [[96, 98], [144, 98]] as const) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; pts.push([cx + Math.cos(a) * 11, cy + Math.sin(a) * 5]); }
    for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI; pts.push([120 + Math.cos(a) * 20, 150 + Math.sin(a) * 6]); }
    return pts;
  }, []);
}

const EVENTS = [
  { t: 'Session started · camera + screen', tone: 'ok' },
  { t: 'Identity matched · 0.31 distance', tone: 'ok' },
  { t: 'Q14 answered · 38s', tone: 'ok' },
  { t: 'Gaze away 3.1s · warning', tone: 'warn' },
  { t: 'Coding · 5/5 public tests', tone: 'ok' },
  { t: 'Tab focus lost · logged', tone: 'warn' },
  { t: 'Voice answer graded · 8/10', tone: 'ok' },
  { t: 'Single face · steady', tone: 'ok' },
] as const;

function IntegrityConsole() {
  const reduce = useReducedMotion();
  const mesh = useMesh();
  const [tick, setTick] = useState(3);
  useEffect(() => {
    if (reduce) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 1900);
    return () => window.clearInterval(t);
  }, [reduce]);
  const visible = Array.from({ length: 4 }, (_, i) => ({ ...EVENTS[(tick - i + EVENTS.length * 10) % EVENTS.length], key: tick - i }));
  const integrity = 92 + ((tick * 7) % 7);
  const seconds = 1400 + tick * 2;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="relative">
      <div className="absolute -inset-10 -z-10 rounded-[3rem] bg-[radial-gradient(closest-side,rgba(200,255,46,.14),transparent)] blur-2xl" />
      <div className="lx-glass overflow-hidden rounded-[1.75rem]">
        {/* title bar */}
        <div className="flex items-center justify-between border-b border-white/[.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-volt opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-volt" />
            </span>
            <span className="sx-mono text-[.7rem] uppercase tracking-[.14em] text-white/60">Live session · #A-2291</span>
          </div>
          <span className="sx-mono text-[.72rem] tabular-nums text-white/50">{clock}</span>
        </div>

        <div className="grid gap-px bg-white/[.06] sm:grid-cols-[1.15fr_1fr]">
          {/* camera */}
          <div className="relative aspect-[4/3.4] overflow-hidden bg-ink-900">
            <svg viewBox="0 0 240 224" className="absolute inset-0 h-full w-full" aria-hidden="true">
              <defs>
                <radialGradient id="cam" cx="50%" cy="45%" r="60%">
                  <stop offset="0" stopColor="#1d1e22" />
                  <stop offset="1" stopColor="#0b0b0d" />
                </radialGradient>
              </defs>
              <rect width="240" height="224" fill="url(#cam)" />
              <g stroke="rgba(200,255,46,.2)" strokeWidth=".6" fill="none">
                {[0, 26, 48, 66, 80].map((start, ring) => {
                  const n = 26 - ring * 4;
                  const ringPts = mesh.slice(start, start + n);
                  return <polygon key={ring} points={ringPts.map((p) => p.join(',')).join(' ')} />;
                })}
                {mesh.slice(0, 26).map((p, i) => {
                  const inner = mesh[26 + Math.round((i / 26) * 22) % 22];
                  return i % 2 ? null : <line key={i} x1={p[0]} y1={p[1]} x2={inner[0]} y2={inner[1]} />;
                })}
              </g>
              {mesh.map(([x, y], i) => (
                <motion.circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={i % 9 === 0 ? 1.4 : 0.9}
                  fill={i % 9 === 0 ? '#c8ff2e' : 'rgba(237,234,227,.55)'}
                  animate={reduce ? undefined : { opacity: [0.35, 1, 0.35] }}
                  transition={{ duration: 2.6, repeat: Infinity, delay: (i % 13) * 0.12 }}
                />
              ))}
              {/* tracking frame */}
              <g stroke="#c8ff2e" strokeWidth="1.4" fill="none">
                <path d="M50 22 h-14 v14 M190 22 h14 v14 M50 202 h-14 v-14 M190 202 h14 v-14" />
              </g>
            </svg>
            {!reduce && <div className="lx-scan pointer-events-none absolute inset-x-0 top-0 h-16" />}
            <div className="absolute inset-x-3 bottom-3 flex flex-wrap gap-1.5">
              {['1 face', 'gaze 4°', 'screen ●'].map((t) => (
                <span key={t} className="sx-mono rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[.64rem] text-white/75 backdrop-blur">{t}</span>
              ))}
            </div>
          </div>

          {/* readout */}
          <div className="flex flex-col bg-ink-900/80 p-5">
            <p className="sx-eyebrow">Integrity</p>
            <div className="mt-3 flex items-end gap-3">
              <span className="text-6xl font-semibold tabular-nums tracking-[-0.06em] text-ivory">{integrity}</span>
              <span className="mb-2 text-sm text-white/45">/ 100</span>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10">
              <motion.div className="h-full rounded-full bg-volt" animate={{ width: `${integrity}%` }} transition={{ duration: 1.2, ease: EASE }} />
            </div>
            <p className="sx-eyebrow mt-6">Event log</p>
            <ul className="mt-2 flex-1 space-y-1.5 overflow-hidden" aria-live="off">
              <AnimatePresence initial={false}>
                {visible.map((e) => (
                  <motion.li
                    key={e.key}
                    layout
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5, ease: EASE }}
                    className="flex items-start gap-2 text-[.78rem] leading-snug text-white/70"
                  >
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${e.tone === 'warn' ? 'bg-signal-amber' : 'bg-volt'}`} />
                    {e.t}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------- hero */

export function SignalHero({ onCandidate, onRecruiter }: Props) {
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 800], [0, 120]);
  const fade = useTransform(scrollY, [0, 600], [1, 0.25]);
  const reduce = useReducedMotion();

  return (
    <section id="top" className="relative isolate overflow-hidden pt-28 sm:pt-32">
      <div className="lx-grid pointer-events-none absolute inset-0 -z-10" />
      <div className="pointer-events-none absolute left-1/2 top-[-20%] -z-10 h-[70vh] w-[90vw] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(200,255,46,.08),transparent)]" />

      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {/* meta row */}
        <motion.div
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.2 }}
          className="sx-mono flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4 text-[.7rem] uppercase tracking-[.14em] text-white/45"
        >
          <span>Assessment &amp; integrity platform</span>
          <span className="hidden sm:inline">Aptitude — Communication — AI — Coding — Interview</span>
          <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-volt" /> 6 sections live</span>
        </motion.div>

        <div className="grid items-center gap-12 pb-16 pt-10 lg:grid-cols-[1.2fr_1fr] lg:gap-16 lg:pb-24 lg:pt-12">
          <motion.div style={reduce ? undefined : { y, opacity: fade }}>
            <MaskLines
              as="h1"
              immediate
              delay={0.15}
              label="Hire on evidence, not instinct."
              className="text-[clamp(3.4rem,10vw,10rem)] font-semibold leading-[.88] tracking-[-0.05em] text-ivory"
              lines={[
                'Hire on',
                <span key="e" className="sx-serif text-volt">evidence,</span>,
                <span key="n" className="text-white/30">not instinct.</span>,
              ]}
            />
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 1, delay: 0.7, ease: EASE }}
              className="mt-10 max-w-xl"
            >
              <p className="text-lg leading-relaxed text-white/60 sm:text-xl">
                Hirex runs aptitude, communication, AI literacy, coding and a CV-driven voice interview in one proctored sitting — then hands
                you a report where every score traces back to an answer, a test case or a time-stamped event.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Magnet>
                  <PillButton size="lg" onClick={onCandidate}>Take an assessment</PillButton>
                </Magnet>
                <PillButton size="lg" variant="ghost" onClick={onRecruiter}>Recruiter login</PillButton>
              </div>
              <p className="sx-mono mt-6 text-[.7rem] uppercase tracking-[.14em] text-white/35">Runs in the browser · camera, mic &amp; screen share</p>
            </motion.div>
          </motion.div>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 40, rotateX: 12 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            transition={{ duration: 1.4, delay: 0.45, ease: EASE }}
            style={{ transformPerspective: 1200 }}
          >
            <IntegrityConsole />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
