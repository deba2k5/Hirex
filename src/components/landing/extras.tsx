import { useEffect, useRef, useState } from 'react';
import { motion, useInView, useScroll, useSpring } from 'framer-motion';
import { Reveal } from './motion';

/** A thin champagne line across the top of the page that fills as you scroll. */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 28, mass: 0.3 });
  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="fixed inset-x-0 top-0 z-[60] h-[2px] origin-left bg-gradient-to-r from-champagne-deep via-champagne to-champagne-light"
    />
  );
}

function CountUp({ to, suffix = '', decimals = 0 }: { to: number; suffix?: string; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-10%' });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const start = performance.now();
    const dur = 1600;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setN(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to]);
  return <span ref={ref}>{n.toFixed(decimals)}{suffix}</span>;
}

const STATS: Array<{ to: number; suffix?: string; decimals?: number; label: string }> = [
  { to: 6, label: 'Assessment sections' },
  { to: 4, label: 'Coding languages' },
  { to: 2000, label: 'AI-assist credits in Coding II' },
  { to: 3, label: 'Strikes to confirm a flag' },
];

/** Four large serif figures that count up as they scroll into view. */
export function StatsBand() {
  return (
    <section className="relative border-y border-white/[.06] bg-ink-950">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-champagne/40 to-transparent" />
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-y-10 px-5 py-16 sm:px-8 lg:grid-cols-4">
        {STATS.map((s, i) => (
          <Reveal key={s.label} delay={i * 0.08} y={18}>
            <div className="text-center lg:border-l lg:border-white/[.07] lg:first:border-l-0">
              <p className="font-display text-6xl leading-none text-ivory sm:text-7xl">
                <span className="lx-text-gold"><CountUp to={s.to} suffix={s.suffix} decimals={s.decimals} /></span>
              </p>
              <p className="mt-4 text-[.7rem] font-semibold uppercase tracking-[.22em] text-white/45">{s.label}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
