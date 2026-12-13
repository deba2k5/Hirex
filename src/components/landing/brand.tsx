export const BRAND = {
  name: 'Hirex',
  tagline: 'Intelligent talent assessment',
  repo: 'https://github.com/deba2k5/Hirex',
};

/** The Hirex mark: a liquid, connected "H" in champagne gold, set in a dark rounded tile. */
export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Hirex"
      className={`relative inline-grid place-items-center rounded-[28%] border border-volt/50 bg-[#0c0c0e] ${className}`}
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
    <span className={`text-[1.4rem] font-semibold leading-none tracking-[-0.04em] text-ivory ${className}`}>
      Hire<span className="sx-serif text-[1.08em] text-volt">x</span>
    </span>
  );
}
