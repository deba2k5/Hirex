import { useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { ArrowLeft, Compass } from 'lucide-react';
import { BrandMark, Wordmark } from '@/components/landing/brand';
import { Hills } from '@/components/shell/MeadowStage';

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-white">
      <header className="relative z-10 flex items-center gap-2.5 px-6 py-5 sm:px-10">
        <a href="/" className="inline-flex items-center gap-2.5" aria-label="Hirex home">
          <BrandMark className="h-8 w-8" />
          <Wordmark />
        </a>
      </header>
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 pb-[24vh] text-center">
        <p className="mw-chip"><i><Compass /></i>Page not found</p>
        <p className="font-display mt-6 text-[6.5rem] font-light leading-none tracking-[-0.03em] text-ink sm:text-[9rem]">
          4<em className="text-brand">0</em>4
        </p>
        <h1 className="font-display mt-4 text-[2rem] font-light text-ink">This page <em>doesn't exist</em></h1>
        <p className="mx-auto mt-3 max-w-sm text-ink/65">The link may be broken, or the page may have moved.</p>
        <a href="/" className="lx-btn-gold mt-8 inline-flex h-12 items-center gap-2 rounded-full px-7 text-[.9rem]">
          <ArrowLeft className="h-4 w-4" /> Back to Hirex
        </a>
      </main>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[30vh]">
        <Hills className="h-full w-full" />
      </div>
    </div>
  );
};

export default NotFound;
