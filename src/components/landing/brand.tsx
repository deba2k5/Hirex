import { useId } from 'react';

export const BRAND = {
  name: 'Hirex',
  tagline: 'Intelligent talent assessment',
  repo: 'https://github.com/deba2k5/Recruitix',
};

/** The Hirex monogram: a champagne ring with a stylised H. Pure SVG, no image file. */
export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 40 40" className={className} role="img" aria-label="Hirex">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f1dfb4" />
          <stop offset=".55" stopColor="#d8b97a" />
          <stop offset="1" stopColor="#a98643" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#0a0c11" stroke={`url(#g${id})`} strokeWidth="1.4" />
      <path
        d="M12 11h3.6v6.6h8.8V11H28v18h-3.6v-7.8h-8.8V29H12Z"
        fill={`url(#g${id})`}
      />
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display text-[1.65rem] leading-none tracking-tight text-ivory ${className}`}>
      Hire<span className="italic text-champagne">x</span>
    </span>
  );
}
