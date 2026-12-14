import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import { BrandMark } from '../brand';
import { EASE, Magnet, MaskLines, PillButton } from './primitives';
import { FACE_BLEND, FACE_CONTOURS, FACE_H, FACE_IRIS, FACE_PITCH, FACE_PTS, FACE_TESS, FACE_W, FACE_YAW } from './faceScanData';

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

const pathFor = (pairs: number[]) => {
  let d = '';
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i] * 2, b = pairs[i + 1] * 2;
    d += `M${FACE_PTS[a]} ${FACE_PTS[a + 1]}L${FACE_PTS[b]} ${FACE_PTS[b + 1]}`;
  }
  return d;
};
const TESS_D = pathFor(FACE_TESS);
const CONTOUR_D = pathFor(FACE_CONTOURS);
const IRIS_D = pathFor(FACE_IRIS);
const pt = (i: number) => [FACE_PTS[i * 2], FACE_PTS[i * 2 + 1]] as const;
const DOTS = Array.from({ length: FACE_PTS.length / 2 }, (_, i) => pt(i));
const BOX = (() => {
  const xs = DOTS.map((p) => p[0]), ys = DOTS.map((p) => p[1]);
  const pad = 8;
  const x0 = Math.max(3, Math.min(...xs) - pad), y0 = Math.max(3, Math.min(...ys) - pad);
  const x1 = Math.min(FACE_W - 3, Math.max(...xs) + pad), y1 = Math.min(FACE_H - 3, Math.max(...ys) + pad);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
})();
/** Nose tip, eye corners, irises, mouth corners, chin, forehead. */
const KEY_POINTS = [1, 33, 133, 362, 263, 468, 473, 61, 291, 152, 10];
const blend = Object.fromEntries(FACE_BLEND) as Record<string, number>;
/** Leader: landmark → elbow → edge; the chip sits on top of the leader at the edge. */
const CALLOUTS = [
  { at: 468, elbow: 70, y: 62, side: 'left' as const, label: 'Eye squint', value: blend.eyeSquintLeft },
  { at: 61, elbow: 84, y: 226, side: 'left' as const, label: 'Mouth press', value: blend.mouthPressRight },
  { at: 152, elbow: 198, y: 250, side: 'right' as const, label: 'Jaw open', value: blend.jawOpen },
];
const EDGE = { left: 6, right: FACE_W - 6 };
const EXPRESSION = [
  { label: 'Eye squint', value: blend.eyeSquintLeft },
  { label: 'Gaze up', value: blend.eyeLookUpLeft },
  { label: 'Mouth press', value: blend.mouthPressRight },
  { label: 'Brow down', value: blend.browDownLeft },
];
const pct = (v: number, max: number) => `${(v / max) * 100}%`;

function FaceScan({ jitter }: { jitter: number }) {
  const reduce = useReducedMotion();
  const loop = { duration: 6.5, repeat: Infinity, ease: 'linear' as const };
  const c = 14; // bracket length
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-ink-950">
      <div className="relative w-full" style={{ aspectRatio: `${FACE_W} / ${FACE_H}` }}>
        <svg viewBox={`0 0 ${FACE_W} ${FACE_H}`} className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="fs-vig" cx="52%" cy="46%" r="62%">
              <stop offset=".55" stopColor="#0a0a0c" stopOpacity="0" />
              <stop offset="1" stopColor="#0a0a0c" stopOpacity=".95" />
            </radialGradient>
            <linearGradient id="fs-sweep" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#c8ff2e" stopOpacity="0" />
              <stop offset="1" stopColor="#c8ff2e" stopOpacity=".22" />
            </linearGradient>
            <clipPath id="fs-reveal">
              {reduce ? (
                <rect width={FACE_W} height={FACE_H} />
              ) : (
                <motion.rect width={FACE_W} initial={{ height: 0 }} animate={{ height: [0, FACE_H, FACE_H, FACE_H] }} transition={{ ...loop, times: [0, 0.45, 0.92, 1] }} />
              )}
            </clipPath>
          </defs>

          <image href="/landing/face-scan.png" width={FACE_W} height={FACE_H} style={{ filter: 'grayscale(1) contrast(1.25) brightness(.58)' }} />
          <rect width={FACE_W} height={FACE_H} fill="#c8ff2e" opacity=".035" />
          <rect width={FACE_W} height={FACE_H} fill="url(#fs-vig)" />

          {/* tessellation, revealed by the sweep */}
          <motion.g
            clipPath="url(#fs-reveal)"
            animate={reduce ? undefined : { opacity: [1, 1, 1, 0] }}
            transition={reduce ? undefined : { ...loop, times: [0, 0.45, 0.86, 1] }}
          >
            <path d={TESS_D} fill="none" stroke="#c8ff2e" strokeOpacity=".2" strokeWidth=".3" />
            {DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r=".55" fill="#edeae3" opacity=".55" />)}
          </motion.g>

          {/* contours + irises: always tracked */}
          <path d={CONTOUR_D} fill="none" stroke="#c8ff2e" strokeOpacity=".85" strokeWidth=".7" strokeLinecap="round" />
          <path d={IRIS_D} fill="none" stroke="#edeae3" strokeOpacity=".9" strokeWidth=".6" />
          {KEY_POINTS.map((i) => {
            const [x, y] = pt(i);
            return (
              <g key={i}>
                <circle cx={x} cy={y} r="3.2" fill="#c8ff2e" opacity=".16" />
                <circle cx={x} cy={y} r="1.3" fill="#c8ff2e" />
              </g>
            );
          })}

          {/* callout leaders */}
          {CALLOUTS.map((co) => {
            const [x, y] = pt(co.at);
            return (
              <g key={co.at}>
                <polyline points={`${x},${y} ${co.elbow},${co.y} ${EDGE[co.side]},${co.y}`} fill="none" stroke="#c8ff2e" strokeOpacity=".75" strokeWidth=".5" />
                <circle cx={EDGE[co.side]} cy={co.y} r="1" fill="#c8ff2e" />
              </g>
            );
          })}

          {/* scan line */}
          {!reduce && (
            <motion.g animate={{ y: [0, FACE_H, FACE_H, FACE_H], opacity: [1, 1, 0, 0] }} transition={{ ...loop, times: [0, 0.45, 0.47, 1] }}>
              <rect x="0" y="-40" width={FACE_W} height="40" fill="url(#fs-sweep)" />
              <rect x="0" y="-.5" width={FACE_W} height="1" fill="#c8ff2e" opacity=".8" />
            </motion.g>
          )}

          {/* tracking box */}
          <g stroke="#c8ff2e" strokeWidth="1.1" fill="none" transform={`translate(${jitter * 0.6} ${-jitter * 0.4})`}>
            <path d={`M${BOX.x} ${BOX.y + c}V${BOX.y}H${BOX.x + c} M${BOX.x + BOX.w - c} ${BOX.y}H${BOX.x + BOX.w}V${BOX.y + c} M${BOX.x} ${BOX.y + BOX.h - c}V${BOX.y + BOX.h}H${BOX.x + c} M${BOX.x + BOX.w - c} ${BOX.y + BOX.h}H${BOX.x + BOX.w}V${BOX.y + BOX.h - c}`} />
          </g>
        </svg>

        {/* HTML labels positioned in image space */}
        <span
          className="sx-mono absolute bg-volt px-1.5 py-px text-[.56rem] font-semibold uppercase tracking-[.1em] text-ink-950"
          style={{ left: `${(BOX.x / FACE_W) * 100}%`, top: `${(BOX.y / FACE_H) * 100}%`, transform: 'translateY(-100%)' }}
        >
          Face 0.98
        </span>
        {CALLOUTS.map((co) => (
          <span
            key={co.at}
            className="sx-mono absolute whitespace-nowrap rounded-md border border-volt/30 bg-black/70 px-1.5 py-0.5 text-[.56rem] uppercase tracking-[.1em] text-white/75 backdrop-blur"
            style={{ left: `${(EDGE[co.side] / FACE_W) * 100}%`, top: `${(co.y / FACE_H) * 100}%`, transform: co.side === 'left' ? 'translate(0, calc(-100% - 3px))' : 'translate(-100%, calc(-100% - 3px))' }}
          >
            {co.label} <span className="text-volt">{co.value.toFixed(2)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Sparkline({ data }: { data: number[] }) {
  const w = 104, h = 38, min = 80, max = 100;
  const pts = data.map((d, i) => [(i / Math.max(1, data.length - 1)) * w, h - ((d - min) / (max - min)) * h] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[38px] w-[104px] overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id="sx-spark" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#c8ff2e" stopOpacity=".3" />
          <stop offset="1" stopColor="#c8ff2e" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill="url(#sx-spark)" />
      <path d={line} fill="none" stroke="#c8ff2e" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="4" fill="#c8ff2e" opacity=".25" />
      <circle cx={lx} cy={ly} r="2" fill="#c8ff2e" />
    </svg>
  );
}

const EVENTS = [
  { t: 'Session started · camera + screen', tone: 'ok' },
  { t: 'Identity matched · 0.31 distance', tone: 'ok' },
  { t: 'Expression neutral · steady', tone: 'ok' },
  { t: 'Gaze away 3.1s', tone: 'warn' },
  { t: 'Coding · 5/5 public tests', tone: 'ok' },
  { t: 'Tab focus lost · logged', tone: 'warn' },
  { t: 'Voice answer graded · 8/10', tone: 'ok' },
  { t: 'Single face · 478 landmarks', tone: 'ok' },
] as const;

type LogItem = { id: number; t: string; tone: 'ok' | 'warn'; at: string };
const clockAt = (tick: number) => { const s = 1400 + tick * 2; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

function initialConsole() {
  let score = 95;
  const history: number[] = [];
  const log: LogItem[] = [];
  for (let tick = 0; tick < 24; tick++) {
    const e = EVENTS[tick % EVENTS.length];
    score = Math.min(99, Math.max(84, score + (e.tone === 'warn' ? -3 : 1)));
    history.push(score);
    log.unshift({ id: tick, t: e.t, tone: e.tone, at: clockAt(tick) });
  }
  return { tick: 24, score, history, log: log.slice(0, 3) };
}

function IntegrityConsole() {
  const reduce = useReducedMotion();
  const [state, setState] = useState(initialConsole);
  const [jitter, setJitter] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => {
      setState((s) => {
        const e = EVENTS[s.tick % EVENTS.length];
        const score = Math.min(99, Math.max(84, s.score + (e.tone === 'warn' ? -3 : 1)));
        return {
          tick: s.tick + 1,
          score,
          history: [...s.history.slice(-23), score],
          log: [{ id: s.tick, t: e.t, tone: e.tone, at: clockAt(s.tick) }, ...s.log].slice(0, 3),
        };
      });
    }, 2400);
    const jt = window.setInterval(() => setJitter(Math.round((Math.random() * 2 - 1) * 10) / 10), 700);
    return () => { window.clearInterval(id); window.clearInterval(jt); };
  }, [reduce]);

  const review = state.log[0]?.tone === 'warn';
  const yaw = FACE_YAW + Math.round(jitter);
  const pitch = FACE_PITCH - Math.round(jitter * 0.6);
  const signed = (n: number) => `${n >= 0 ? '+' : '−'}${String(Math.abs(n)).padStart(2, '0')}°`;

  return (
    <div className="relative">
      <div className="absolute -inset-10 -z-10 rounded-[3rem] bg-[radial-gradient(closest-side,rgba(200,255,46,.14),transparent)] blur-2xl" />
      <div className="overflow-hidden rounded-[1.75rem] border border-white/[.09] bg-ink-900/90 shadow-[0_40px_120px_-40px_rgba(0,0,0,.9)] backdrop-blur">
        {/* title bar */}
        <div className="flex items-center justify-between border-b border-white/[.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-volt opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-volt" />
            </span>
            <span className="sx-mono text-[.68rem] uppercase tracking-[.16em] text-white/60">Live session</span>
            <span className="sx-mono text-[.68rem] text-white/30">#A-2291</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="sx-mono hidden text-[.62rem] uppercase tracking-[.16em] text-white/35 sm:inline">Technical interview</span>
            <span className="sx-mono rounded-md border border-white/10 px-2 py-0.5 text-[.68rem] tabular-nums text-white/70">{clockAt(state.tick)}</span>
          </div>
        </div>

        <div className="grid gap-px bg-white/[.06] sm:grid-cols-[1.12fr_1fr]">
          {/* camera */}
          <div className="relative min-h-[340px] overflow-hidden">
            <FaceScan jitter={reduce ? 0 : jitter} />
            <div className="sx-mono pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 text-[.58rem] uppercase tracking-[.16em] text-white/55">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-signal-red" />Rec · Cam 01
            </div>
            <div className="sx-mono pointer-events-none absolute right-3 top-3 text-[.58rem] uppercase tracking-[.16em] text-white/40">Mesh 468 + iris 10</div>
            <div className="pointer-events-none absolute inset-x-3 bottom-3 grid grid-cols-4 divide-x divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-black/65 backdrop-blur-md">
              {[
                { k: 'Faces', v: '1' },
                { k: 'Yaw', v: signed(yaw) },
                { k: 'Pitch', v: signed(pitch) },
                { k: 'Points', v: String(FACE_PTS.length / 2) },
              ].map((x) => (
                <div key={x.k} className="px-2 py-1.5">
                  <p className="sx-mono text-[.5rem] uppercase tracking-[.18em] text-white/40">{x.k}</p>
                  <p className="sx-mono text-[.72rem] tabular-nums text-ivory">{x.v}</p>
                </div>
              ))}
            </div>
          </div>

          {/* readout */}
          <div className="flex flex-col bg-ink-900/80 p-5">
            <div className="flex items-center justify-between">
              <p className="sx-eyebrow">Integrity</p>
              <span className={`sx-mono rounded-full border px-2 py-0.5 text-[.58rem] uppercase tracking-[.16em] transition-colors ${review ? 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber' : 'border-volt/30 bg-volt/10 text-volt'}`}>
                {review ? 'Flag logged' : 'Clear'}
              </span>
            </div>
            <div className="mt-2 flex items-end justify-between gap-3">
              <div className="flex items-end gap-1.5">
                <span className="text-[3.6rem] font-semibold leading-none tabular-nums tracking-[-0.06em] text-ivory">{state.score}</span>
                <span className="mb-1.5 text-sm text-white/40">/100</span>
              </div>
              <div className="mb-1"><Sparkline data={state.history} /></div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/[.07] pt-4">
              <p className="sx-eyebrow">Expression</p>
              <span className="sx-mono text-[.58rem] uppercase tracking-[.14em] text-white/30">52 blendshapes</span>
            </div>
            <div className="mt-3 space-y-2.5">
              {EXPRESSION.map((s, i) => {
                const v = Math.max(0, s.value + (reduce ? 0 : ((jitter * (i % 2 ? -1 : 1)) / 50)));
                return (
                  <div key={s.label} className="grid grid-cols-[5.6rem_1fr_2.2rem] items-center gap-3">
                    <span className="sx-mono text-[.58rem] uppercase tracking-[.12em] text-white/50">{s.label}</span>
                    <div className="h-[3px] overflow-hidden rounded-full bg-white/[.07]">
                      <motion.div className="h-full rounded-full bg-volt" animate={{ width: pct(v, 0.5) }} transition={{ duration: 0.6, ease: EASE }} />
                    </div>
                    <span className="sx-mono text-right text-[.66rem] tabular-nums text-white/80">{v.toFixed(2)}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/[.07] pt-4">
              <p className="sx-eyebrow">Event log</p>
              <span className="sx-mono text-[.58rem] uppercase tracking-[.14em] text-white/30">{state.tick} events</span>
            </div>
            <ul className="mt-2.5 space-y-2" aria-live="off">
              <AnimatePresence initial={false} mode="popLayout">
                {state.log.map((e, i) => (
                  <motion.li
                    key={e.id}
                    layout
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1 - i * 0.22, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: EASE }}
                    className="grid grid-cols-[auto_auto_1fr] items-center gap-2.5 text-[.76rem] leading-snug"
                  >
                    <span className="sx-mono text-[.62rem] tabular-nums text-white/35">{e.at}</span>
                    <span className={`h-1.5 w-1.5 rounded-full ${e.tone === 'warn' ? 'bg-signal-amber' : 'bg-volt'}`} />
                    <span className={`truncate ${e.tone === 'warn' ? 'text-signal-amber' : 'text-white/75'}`}>{e.t}</span>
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
