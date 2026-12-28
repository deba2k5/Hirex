import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Loader, XCircle } from 'lucide-react';
import { enterDemo, setupApi, type SetupCheck } from '@/lib/templates';

/** The platform admin's first-run checklist: what is configured, without showing any value. */
export default function SetupChecklist() {
  const [data, setData] = useState<{ ready: boolean; checks: SetupCheck[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setupApi.status().then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6" aria-labelledby="setup-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="setup-title" className="text-lg text-ivory">{data.ready ? 'Setup complete' : 'Finish setting up Hirex'}</h3>
        <button onClick={() => { setBusy(true); void enterDemo(); }} disabled={busy} className="lx-btn-glass inline-flex h-9 items-center gap-2 rounded-full px-4 text-[.78rem] disabled:opacity-50">{busy && <Loader className="h-3.5 w-3.5 animate-spin" />} Open the demo workspace</button>
      </div>
      <ul className="mt-4 space-y-2">
        {data.checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 text-[.86rem]">
            {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-volt" aria-hidden="true" /> : c.required ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-signal-red" aria-hidden="true" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-white/55" aria-hidden="true" />}
            <span><span className="text-ivory">{c.label}</span>{!c.required && <span className="text-white/55"> (optional)</span>}<span className="sr-only">{c.ok ? ': done' : ': not done'}</span>{!c.ok && <span className="block text-[.78rem] text-white/60">{c.hint}</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
