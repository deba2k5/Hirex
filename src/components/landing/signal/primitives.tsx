import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';
import { animate, motion, useInView, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Fade and rise into view once. */
export function Rise({ children, delay = 0, y = 40, className = '' }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-10% 0px' }}
      transition={{ duration: 1.1, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/**
 * A headline whose lines slide up out of a mask, one after another.
 * Each line is a ReactNode, so a line can hold a serif-italic accent.
 */
export function MaskLines({
  lines,
  className = '',
  lineClassName = '',
  delay = 0,
  immediate = false,
  as: Tag = 'h2',
  label,
}: {
  lines: ReactNode[];
  className?: string;
  lineClassName?: string;
  delay?: number;
  immediate?: boolean;
  as?: 'h1' | 'h2' | 'p';
  label: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const inView = useInView(ref, { once: true, margin: '-8% 0px' });
  const reduce = useReducedMotion();
  const go = immediate || inView;
  return (
    <Tag ref={ref} className={className} aria-label={label}>
      {lines.map((line, i) => (
        <span key={i} aria-hidden="true" className="block overflow-hidden pb-[0.08em]">
          <motion.span
            className={`block will-change-transform ${lineClassName}`}
            initial={reduce ? false : { y: '108%' }}
            animate={go ? { y: '0%' } : undefined}
            transition={{ duration: 1.15, ease: EASE, delay: delay + i * 0.09 }}
          >
            {line}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

/** Counts up to `to` when scrolled into view. */
export function CountUp({ to, suffix = '', duration = 1.6, className = '' }: { to: number; suffix?: string; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-10% 0px' });
  const reduce = useReducedMotion();
  const [value, setValue] = useState(reduce ? to : 0);
  useEffect(() => {
    if (!inView || reduce) return;
    const c = animate(0, to, { duration, ease: EASE, onUpdate: (v) => setValue(Math.round(v)) });
    return () => c.stop();
  }, [inView, reduce, to, duration]);
  return (
    <span ref={ref} className={className}>
      {value}
      {suffix}
    </span>
  );
}

/** Leans toward the pointer; springs back on leave. */
export function Magnet({ children, strength = 0.25, className = '' }: { children: ReactNode; strength?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const x = useSpring(useMotionValue(0), { stiffness: 220, damping: 18, mass: 0.4 });
  const y = useSpring(useMotionValue(0), { stiffness: 220, damping: 18, mass: 0.4 });
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reduce || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * strength);
    y.set((e.clientY - (r.top + r.height / 2)) * strength);
  };
  return (
    <motion.div ref={ref} onMouseMove={onMove} onMouseLeave={() => { x.set(0); y.set(0); }} style={{ x, y }} className={`inline-block ${className}`}>
      {children}
    </motion.div>
  );
}

/** Pointer-following light inside a card. */
export function useSpotlight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const onMouseMove = (e: MouseEvent<T>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return { ref, onMouseMove };
}

/** Small mono label with a leading index, e.g. "(02) — Process". */
export function Eyebrow({ index, children, className = '' }: { index?: string; children: ReactNode; className?: string }) {
  return (
    <p className={`sx-eyebrow flex items-center gap-3 ${className}`}>
      {index && <span className="text-volt">({index})</span>}
      <span className="h-px w-8 bg-white/20" />
      <span>{children}</span>
    </p>
  );
}

/** An arrow that slides out and back in on hover of its group. */
export function ArrowSlide({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <span className={`relative inline-block overflow-hidden ${className}`} aria-hidden="true">
      <svg viewBox="0 0 16 16" className="absolute inset-0 h-full w-full transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)] group-hover:translate-x-full">
        <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <svg viewBox="0 0 16 16" className="absolute inset-0 h-full w-full -translate-x-full transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)] group-hover:translate-x-0">
        <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** Primary pill button (volt) and its quiet sibling. */
export function PillButton({
  children,
  onClick,
  variant = 'volt',
  size = 'md',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'volt' | 'ghost';
  size?: 'md' | 'lg';
  className?: string;
}) {
  const sz = size === 'lg' ? 'h-14 px-7 text-[1.02rem]' : 'h-11 px-5 text-[.92rem]';
  const look = variant === 'volt' ? 'lx-btn-gold' : 'lx-btn-glass';
  return (
    <button type="button" onClick={onClick} className={`group inline-flex items-center gap-3 rounded-full font-semibold ${sz} ${look} ${className}`}>
      <span>{children}</span>
      <ArrowSlide />
    </button>
  );
}
