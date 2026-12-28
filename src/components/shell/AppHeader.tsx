import type { ReactNode } from 'react';
import { BrandMark, Wordmark } from '@/components/landing/brand';

interface Props {
  /** where you are, e.g. "Assessments"; shown as a breadcrumb after the logo */
  section?: string;
  /** a second breadcrumb step, e.g. the open tab */
  crumb?: string;
  /** the signed-in person, shown as an avatar */
  user?: { name?: string | null; email?: string | null } | null;
  /** shown before the logo, e.g. a menu button on small screens */
  leading?: ReactNode;
  /** hide the logo when a sidebar already shows it */
  bare?: boolean;
  /** buttons on the right */
  children?: ReactNode;
}

const initialsOf = (label: string) => {
  const words = label.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || label[0]?.toUpperCase() || '';
};

/** The bar across the top of every signed-in screen: logo, breadcrumb, actions and avatar. */
export default function AppHeader({ section, crumb, user, leading, bare, children }: Props) {
  const label = (user?.name || user?.email || '').trim();
  const initials = label ? initialsOf(label) : '';
  return (
    <header className="glass-panel sticky top-0 z-30 border-b border-[#e4e4ea] bg-white/85">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        {leading}
        {!bare && (
          <span className="flex shrink-0 items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <Wordmark className="hidden sm:inline" />
          </span>
        )}
        {(section || crumb) && (
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[.86rem] text-ink/55">
            {!bare && <span aria-hidden="true" className="text-ink/25">/</span>}
            {section && <span className={`truncate ${crumb ? '' : 'font-medium text-ink'}`}>{section}</span>}
            {crumb && <><span aria-hidden="true" className="text-ink/25">/</span><span className="truncate font-medium text-ink" aria-current="page">{crumb}</span></>}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {children}
          {initials && (
            <span title={label} className="ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-[.72rem] font-semibold tracking-wide text-white">
              {initials}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

/** A quiet pill button for the header. */
export function HeaderButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e4e4ea] bg-white px-4 text-[.8rem] font-medium text-ink/75 transition-colors hover:border-[#c4cefa] hover:bg-[#f1f4ff] hover:text-ink"
    >
      {children}
    </button>
  );
}
