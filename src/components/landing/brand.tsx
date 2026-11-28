export const BRAND = {
  name: 'Hirex',
  tagline: 'Intelligent talent assessment',
  repo: 'https://github.com/deba2k5/Recruitix',
};

/** The Hirex mark: a liquid, connected "H" in champagne gold, set in a dark rounded tile. */
export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Hirex"
      className={`relative inline-grid place-items-center rounded-[28%] border border-champagne/60 bg-[#0a0c11] ${className}`}
    >
      <span
        aria-hidden="true"
        className="block h-[72%] w-[72%] bg-gradient-to-br from-champagne-light via-champagne to-champagne-deep"
        style={{
          WebkitMaskImage: 'url(/img/hirex-mark.png)',
          maskImage: 'url(/img/hirex-mark.png)',
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
        }}
      />
    </span>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display text-[1.65rem] leading-none tracking-tight text-ivory ${className}`}>
      Hire<span className="italic text-champagne">x</span>
    </span>
  );
}
