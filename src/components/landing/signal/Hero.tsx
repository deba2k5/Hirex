import { useEffect, useRef, useState } from 'react';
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

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/** A point on a stylised 3D head. u: longitude (0 faces the camera), v: -1 crown … 1 chin. */
function headPoint(u: number, v: number): [number, number, number] {
  let w = Math.sqrt(Math.max(0, 1 - v * v));
  if (v > 0.12) w *= 1 - 0.3 * smooth((v - 0.12) / 0.88); // jaw taper
  const x = w * Math.sin(u);
  let z = 0.9 * w * Math.cos(u);
  const front = Math.exp(-(u * u) / 0.016);
  z += 0.2 * front * Math.exp(-((v - 0.1) ** 2) / 0.028); // nose ridge
  for (const s of [-1, 1]) z -= 0.05 * Math.exp(-((u - s * 0.42) ** 2) / 0.02 - ((v + 0.1) ** 2) / 0.006); // eye sockets
  z += 0.035 * Math.exp(-((v + 0.25) ** 2) / 0.004) * Math.exp(-(u * u) / 0.5); // brow
  z += 0.04 * Math.exp(-(u * u) / 0.05) * Math.exp(-((v - 0.45) ** 2) / 0.004); // lips
  return [x, v * 1.3, z];
}

/** Wireframe polylines + landmarks, built once. */
const HEAD = (() => {
  const lines: [number, number, number][][] = [];
  for (let i = 1; i < 18; i++) {
    const v = -1 + (i / 18) * 2;
    lines.push(Array.from({ length: 73 }, (_, k) => headPoint(-Math.PI + (k / 72) * Math.PI * 2, v)));
  }
  for (let j = 0; j < 22; j++) {
    const u = -Math.PI + (j / 22) * Math.PI * 2;
    lines.push(Array.from({ length: 41 }, (_, k) => headPoint(u, -1 + (k / 40) * 2)));
  }
  const L = (u: number, v: number) => headPoint(u, v);
  const marks = {
    eyeL: L(-0.42, -0.1), eyeR: L(0.42, -0.1), nose: L(0, 0.17), bridge: L(0, -0.08),
    mouthL: L(-0.26, 0.45), mouthR: L(0.26, 0.45), mouthC: L(0, 0.47), chin: L(0, 0.93),
    browL: L(-0.3, -0.27), browR: L(0.3, -0.27), nostL: L(-0.12, 0.24), nostR: L(0.12, 0.24),
  };
  const eyes = [-1, 1].map((s) => Array.from({ length: 17 }, (_, k) => {
    const t = (k / 16) * Math.PI * 2;
    return headPoint(s * 0.42 + 0.13 * Math.cos(t), -0.1 + 0.035 * Math.sin(t));
  }));
  const tip = marks.nose;
  const axis: [number, number, number] = [tip[0], tip[1], tip[2] + 0.5];
  return { lines, marks, eyes, axis };
})();

const FEATURE_EDGES: [keyof typeof HEAD.marks, keyof typeof HEAD.marks][] = [
  ['eyeL', 'bridge'], ['eyeR', 'bridge'], ['bridge', 'nose'], ['nose', 'nostL'], ['nose', 'nostR'],
  ['nostL', 'mouthL'], ['nostR', 'mouthR'], ['mouthL', 'mouthC'], ['mouthC', 'mouthR'], ['mouthC', 'chin'],
  ['browL', 'eyeL'], ['browR', 'eyeR'], ['browL', 'bridge'], ['browR', 'bridge'],
];

function FaceScanner({ onYaw }: { onYaw: (deg: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const yawCb = useRef(onYaw);
  yawCb.current = onYaw;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let w = 0, h = 0, raf = 0, visible = true, lastReport = 0, yawDeg = 0;

    function resize() {
      const r = canvas!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height;
      canvas!.width = Math.round(w * dpr); canvas!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(t: number) {
      const c = ctx!;
      const yaw = 0.36 * Math.sin(t * 0.42) + 0.06 * Math.sin(t * 1.7);
      const pitch = 0.07 * Math.sin(t * 0.55 + 1.2) - 0.05;
      yawDeg = Math.round((yaw * 180) / Math.PI);
      const cy0 = Math.cos(yaw), sy0 = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const scale = Math.min(w * 0.29, h * 0.265);
      const cx = w / 2, cy = h * 0.49;
      const proj = ([x, y, z]: [number, number, number]): [number, number, number] => {
        const x1 = x * cy0 + z * sy0, z1 = -x * sy0 + z * cy0;
        const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
        const k = 3.4 / (3.4 - z2);
        return [cx + x1 * scale * k, cy + y2 * scale * k, z2];
      };

      // backdrop: graphite vignette + dot grid
      c.clearRect(0, 0, w, h);
      const bg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.75);
      bg.addColorStop(0, '#17181b'); bg.addColorStop(1, '#0a0a0c');
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(237,234,227,.05)';
      for (let gx = 9; gx < w; gx += 18) for (let gy = 9; gy < h; gy += 18) c.fillRect(gx, gy, 1, 1);

      // soft glow behind the head
      const glow = c.createRadialGradient(cx, cy, 0, cx, cy, scale * 1.5);
      glow.addColorStop(0, 'rgba(200,255,46,.10)'); glow.addColorStop(1, 'rgba(200,255,46,0)');
      c.fillStyle = glow; c.fillRect(0, 0, w, h);

      // wireframe, depth-shaded in 4 buckets
      const buckets = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const line of HEAD.lines) {
        let prev: [number, number, number] | null = null;
        for (const p of line) {
          const q = proj(p);
          if (q[2] > -0.1) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]); }
          if (prev && prev[2] > 0 && q[2] > 0) {
            const b = Math.min(3, Math.floor(((prev[2] + q[2]) / 2 / 0.95) * 4));
            buckets[b].moveTo(prev[0], prev[1]); buckets[b].lineTo(q[0], q[1]);
          }
          prev = q;
        }
      }
      c.lineWidth = 0.7;
      [0.07, 0.14, 0.24, 0.4].forEach((a, i) => { c.strokeStyle = `rgba(200,255,46,${a})`; c.stroke(buckets[i]); });

      // feature mesh + eye contours
      const m = Object.fromEntries(Object.entries(HEAD.marks).map(([k, p]) => [k, proj(p)])) as Record<keyof typeof HEAD.marks, [number, number, number]>;
      c.strokeStyle = 'rgba(237,234,227,.32)'; c.lineWidth = 0.7;
      c.beginPath();
      for (const [a, b] of FEATURE_EDGES) if (m[a][2] > 0 && m[b][2] > 0) { c.moveTo(m[a][0], m[a][1]); c.lineTo(m[b][0], m[b][1]); }
      c.stroke();
      c.strokeStyle = 'rgba(200,255,46,.75)'; c.lineWidth = 1;
      for (const eye of HEAD.eyes) {
        const pts = eye.map(proj);
        if (pts.every((p) => p[2] > 0)) { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); }
      }
      for (const [k, p] of Object.entries(m)) {
        if (p[2] <= 0) continue;
        const key = k === 'eyeL' || k === 'eyeR' || k === 'nose' || k === 'chin';
        if (key) { c.fillStyle = 'rgba(200,255,46,.18)'; c.beginPath(); c.arc(p[0], p[1], 4.5, 0, Math.PI * 2); c.fill(); }
        c.fillStyle = key ? '#c8ff2e' : 'rgba(237,234,227,.85)';
        c.beginPath(); c.arc(p[0], p[1], key ? 1.8 : 1.3, 0, Math.PI * 2); c.fill();
      }

      // head-pose axis out of the nose
      const a0 = m.nose, a1 = proj(HEAD.axis);
      c.strokeStyle = '#c8ff2e'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(a0[0], a0[1]); c.lineTo(a1[0], a1[1]); c.stroke();
      c.fillStyle = '#c8ff2e'; c.beginPath(); c.arc(a1[0], a1[1], 2, 0, Math.PI * 2); c.fill();

      // tracking box
      const pad = 12;
      const bx = minX - pad, by = minY - pad, bw = maxX - minX + pad * 2, bh = maxY - minY + pad * 2;
      const len = 14;
      c.strokeStyle = '#c8ff2e'; c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(bx, by + len); c.lineTo(bx, by); c.lineTo(bx + len, by);
      c.moveTo(bx + bw - len, by); c.lineTo(bx + bw, by); c.lineTo(bx + bw, by + len);
      c.moveTo(bx, by + bh - len); c.lineTo(bx, by + bh); c.lineTo(bx + len, by + bh);
      c.moveTo(bx + bw - len, by + bh); c.lineTo(bx + bw, by + bh); c.lineTo(bx + bw, by + bh - len);
      c.stroke();
      c.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      const label = 'FACE 0.98';
      const lw = c.measureText(label).width + 10;
      c.fillStyle = '#c8ff2e'; c.fillRect(bx, by - 17, lw, 14);
      c.fillStyle = '#0a0a0c'; c.fillText(label, bx + 5, by - 7);

      // scan sweep, clipped to the box
      if (!reduce) {
        const sy = by + ((t * 0.32) % 1) * bh;
        c.save();
        c.beginPath(); c.rect(bx, by, bw, bh); c.clip();
        const band = c.createLinearGradient(0, sy - 36, 0, sy);
        band.addColorStop(0, 'rgba(200,255,46,0)'); band.addColorStop(1, 'rgba(200,255,46,.13)');
        c.fillStyle = band; c.fillRect(bx, sy - 36, bw, 36);
        c.fillStyle = 'rgba(200,255,46,.55)'; c.fillRect(bx, sy, bw, 1);
        c.restore();
      }
    }

    function loop(now: number) {
      raf = 0;
      if (!visible) return;
      draw(now / 1000);
      if (now - lastReport > 250) { lastReport = now; yawCb.current(yawDeg); }
      raf = requestAnimationFrame(loop);
    }

    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduce) draw(0); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !reduce && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(canvas);
    if (reduce) draw(0);
    else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [reduce]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden="true" />;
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
  { t: 'Q14 answered · 38s', tone: 'ok' },
  { t: 'Gaze away 3.1s', tone: 'warn' },
  { t: 'Coding · 5/5 public tests', tone: 'ok' },
  { t: 'Tab focus lost · logged', tone: 'warn' },
  { t: 'Voice answer graded · 8/10', tone: 'ok' },
  { t: 'Single face · steady', tone: 'ok' },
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
  return { tick: 24, score, history, log: log.slice(0, 4) };
}

function IntegrityConsole() {
  const reduce = useReducedMotion();
  const [state, setState] = useState(initialConsole);
  const [yaw, setYaw] = useState(0);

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
          log: [{ id: s.tick, t: e.t, tone: e.tone, at: clockAt(s.tick) }, ...s.log].slice(0, 4),
        };
      });
    }, 2200);
    return () => window.clearInterval(id);
  }, [reduce]);

  const offAxis = Math.abs(yaw) > 16;
  const review = state.log[0]?.tone === 'warn';
  const gaze = Math.max(62, 100 - Math.round(Math.abs(yaw) * 1.4));
  const signals = [
    { label: 'Face presence', value: '1 face', pct: 100 },
    { label: 'Gaze on screen', value: `${gaze}%`, pct: gaze },
    { label: 'Identity match', value: '0.31 dist', pct: 84 },
  ];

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
          <div className="relative min-h-[280px] overflow-hidden bg-ink-950">
            <FaceScanner onYaw={setYaw} />
            <div className="sx-mono pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 text-[.6rem] uppercase tracking-[.16em] text-white/45">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-red" />Cam 01 · 720p
            </div>
            <div className="sx-mono pointer-events-none absolute right-3 top-3 text-[.6rem] uppercase tracking-[.16em] text-white/35">468 pts</div>
            <div className="pointer-events-none absolute inset-x-3 bottom-3 grid grid-cols-3 divide-x divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-black/60 backdrop-blur-md">
              {[
                { k: 'Faces', v: '1', warn: false },
                { k: 'Yaw', v: `${yaw >= 0 ? '+' : '−'}${String(Math.abs(yaw)).padStart(2, '0')}°`, warn: offAxis },
                { k: 'Screen', v: 'Live', warn: false },
              ].map((x) => (
                <div key={x.k} className="px-2.5 py-1.5">
                  <p className="sx-mono text-[.55rem] uppercase tracking-[.18em] text-white/40">{x.k}</p>
                  <p className={`sx-mono text-[.78rem] tabular-nums transition-colors ${x.warn ? 'text-signal-amber' : 'text-ivory'}`}>{x.v}</p>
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

            <div className="mt-5 space-y-3">
              {signals.map((s) => (
                <div key={s.label}>
                  <div className="sx-mono flex justify-between text-[.6rem] uppercase tracking-[.14em]">
                    <span className="text-white/45">{s.label}</span>
                    <span className="tabular-nums text-white/80">{s.value}</span>
                  </div>
                  <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-white/[.07]">
                    <motion.div className="h-full rounded-full bg-volt" animate={{ width: `${s.pct}%` }} transition={{ duration: 0.6, ease: EASE }} />
                  </div>
                </div>
              ))}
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
                    animate={{ opacity: 1 - i * 0.18, y: 0 }}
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
