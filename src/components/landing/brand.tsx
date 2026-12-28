export const BRAND = {
  name: 'Hirex',
  tagline: 'Intelligent talent assessment',
  repo: 'https://github.com/deba2k5/Hirex',
};

/**
 * The Hirex mark: the connected "H" knocked out of a round tile, as on the landing page.
 * `tone="blue"` (default) is a blue tile for white surfaces; `tone="white"` is a white tile for blue or navy ones.
 */
export function BrandMark({ className = 'h-9 w-9', tone = 'blue' }: { className?: string; tone?: 'blue' | 'white' }) {
  return (
    <span
      role="img"
      aria-label="Hirex"
      className={`relative inline-grid shrink-0 place-items-center rounded-full ${tone === 'blue' ? 'bg-brand' : 'bg-white'} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`block h-[64%] w-[64%] ${tone === 'blue' ? 'bg-white' : 'bg-brand'}`}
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
  return <span className={`text-[1.25rem] font-medium leading-none tracking-[-0.03em] text-ink ${className}`}>{BRAND.name}</span>;
}
