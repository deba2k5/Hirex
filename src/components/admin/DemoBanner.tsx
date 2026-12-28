import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { billingApi } from '@/lib/billing';
import { enterDemo, leaveDemo } from '@/lib/templates';

/** Shown inside the demo workspace: all data here is fake, and it can be reset or left. */
export default function DemoBanner() {
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { billingApi.org().then((r) => setDemo(Boolean((r.org as { demo?: boolean } | undefined)?.demo))).catch(() => setDemo(false)); }, []);
  if (!demo) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-champagne/40 bg-champagne/[.08] px-5 py-3 text-[.86rem] text-white/85" role="status">
      <FlaskConical className="h-4 w-4 text-champagne" aria-hidden="true" />
      <span className="flex-1">You are in the demo workspace. Every candidate and result here is fake, and nobody is emailed.</span>
      <button onClick={() => { setBusy(true); void enterDemo(true); }} disabled={busy} className="rounded-full border border-champagne/40 px-4 py-1.5 text-[.8rem] text-champagne hover:bg-champagne/10 disabled:opacity-50">Reset demo</button>
      <button onClick={leaveDemo} className="lx-btn-gold rounded-full px-4 py-1.5 text-[.8rem]">Leave demo</button>
    </div>
  );
}
