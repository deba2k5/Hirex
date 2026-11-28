import { useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '@/components/landing/brand';

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <div className="hirex-app-shell lx-grain flex min-h-screen items-center justify-center px-6">
      <div className="relative text-center">
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-champagne/10 blur-[90px]" />
        <BrandMark className="relative mx-auto mb-8 h-14 w-14" />
        <p className="relative font-display text-[7rem] leading-none sm:text-[10rem]"><span className="lx-text-gold">404</span></p>
        <p className="relative mt-4 font-display text-3xl text-ivory">This page <em className="text-champagne">doesn't exist.</em></p>
        <p className="relative mx-auto mt-3 max-w-sm text-white/50">The link may be broken, or the page may have moved.</p>
        <a href="/" className="lx-btn-gold relative mt-9 inline-flex h-12 items-center gap-2 rounded-full px-7 text-[.9rem]">
          <ArrowLeft className="h-4 w-4" /> Back to Hirex
        </a>
      </div>
    </div>
  );
};

export default NotFound;
