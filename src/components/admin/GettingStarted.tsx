import { useState } from 'react';
import { FlaskConical, Loader } from 'lucide-react';
import { enterDemo } from '@/lib/templates';

const STEPS = [
  ['Upload a question paper', 'A PDF, DOCX or text file. The AI (or a rule-based reader) turns it into questions.'],
  ['Review the questions', 'Fix wording, mark correct options and set points. Nothing is shared yet.'],
  ['Schedule and choose candidates', 'Pick the date, duration and who takes it. Reminders go out 30 minutes before.'],
  ['Publish', 'Assigned candidates see it in their portal and get an email.'],
  ['Watch the results', 'Scores, integrity flags and full reports appear as candidates submit.'],
];

/** A short walkthrough for a recruiter's first exam, with a way to look at sample results first. */
export default function GettingStarted() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6 text-left" aria-labelledby="getting-started">
      <h3 id="getting-started" className="text-lg text-ivory">Your first exam in five steps</h3>
      <ol className="mt-4 space-y-3">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-3">
            <span className="sx-mono grid h-7 w-7 shrink-0 place-items-center rounded-full border border-volt/40 text-[.75rem] text-volt">{i + 1}</span>
            <span><span className="block text-[.9rem] text-ivory">{title}</span><span className="block text-[.8rem] text-white/60">{text}</span></span>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.02] p-4">
        <FlaskConical className="h-5 w-5 text-champagne" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[.84rem] text-white/70">Want to see results first? Open a demo workspace with fake candidates and a finished exam. It is separate from your real data and can be reset at any time.</p>
        <button onClick={() => { setBusy(true); enterDemo().catch((e) => { setError(e instanceof Error ? e.message : 'Could not open the demo.'); setBusy(false); }); }} disabled={busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-50">{busy && <Loader className="h-4 w-4 animate-spin" />} Open the demo workspace</button>
      </div>
      {error && <p role="alert" className="mt-2 text-[.8rem] text-red-200">{error}</p>}
    </section>
  );
}
