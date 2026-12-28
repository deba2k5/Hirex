import { useId, type ReactNode } from 'react';

/** Rolling grass hills, drawn in SVG so they cost nothing to load. */
export function Hills({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 1200 420" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b9dc5a" /><stop offset=".55" stopColor="#5aa62c" /><stop offset="1" stopColor="#1f6a17" /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#8fc63e" /><stop offset=".6" stopColor="#3b8c22" /><stop offset="1" stopColor="#0f4d12" /></linearGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#6fb233" /><stop offset="1" stopColor="#0b3f0f" /></linearGradient>
      </defs>
      <path fill={`url(#${id}a)`} opacity=".9" d="M0 150C170 120 300 170 450 190 640 214 760 120 930 118 1060 116 1140 150 1200 160V420H0Z" />
      <path fill={`url(#${id}b)`} d="M0 250C150 230 280 280 470 288 650 296 780 220 960 226 1080 230 1150 250 1200 262V420H0Z" />
      <path fill={`url(#${id}c)`} d="M0 340C220 318 420 360 640 366 860 372 1020 330 1200 322V420H0Z" />
    </svg>
  );
}

interface Props {
  /** small caps line at the top */
  eyebrow: ReactNode;
  /** a line on the right of the top row */
  aside?: ReactNode;
  /** the centrepiece: usually a white preview card */
  children: ReactNode;
  /** short lines along the bottom, over the grass */
  points?: ReactNode[];
}

/**
 * The blue sky and grass of the landing page, as the second half of a sign-in screen.
 * Everything on it is white type; the hills are decoration.
 */
export default function MeadowStage({ eyebrow, aside, children, points }: Props) {
  return (
    <aside className="relative hidden overflow-hidden bg-[linear-gradient(#1b48e8_45%,#2f5ff2)] text-white lg:flex lg:flex-col">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.5] [background:radial-gradient(rgba(255,255,255,.09)_1.5px,transparent_1.8px)_12px_12px/40px_40px] [mask-image:linear-gradient(#000,transparent_70%)]" />
      <div className="relative flex items-center justify-between px-12 pt-10 text-[.72rem] font-medium uppercase tracking-[.08em] text-white/85">
        <span className="flex items-center gap-2">{eyebrow}</span>
        {aside && <span className="flex items-center gap-2">{aside}</span>}
      </div>
      <div className="relative z-[1] flex flex-1 items-center justify-center px-12 pb-44 pt-10">{children}</div>
      <Hills className="absolute inset-x-0 bottom-0 h-[38%] w-full" />
      {points && points.length > 0 && (
        <ul className="absolute inset-x-0 bottom-0 z-[2] grid gap-x-8 gap-y-2 px-12 pb-9 text-[.9rem] text-white sm:grid-cols-3 [text-shadow:0_1px_10px_rgba(0,45,0,.55)]">
          {points.map((p, i) => <li key={i} className="flex items-start gap-2">{p}</li>)}
        </ul>
      )}
    </aside>
  );
}
