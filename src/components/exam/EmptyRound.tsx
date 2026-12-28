import { Inbox } from 'lucide-react';

/** Shown when a section has no questions set up, in place of a bare line of text. */
export default function EmptyRound({ section }: { section: string }) {
  return (
    <div className="hirex-app-shell flex min-h-screen items-center justify-center px-6">
      <div role="status" className="w-full max-w-md rounded-2xl border border-[#e4e4ea] bg-white p-8 text-center shadow-[0_24px_60px_-40px_rgba(11,11,15,.35)]">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
          <Inbox className="h-5 w-5" />
        </span>
        <p className="font-display mt-5 text-[1.9rem] font-light leading-tight text-ink">
          No questions <em>yet</em>
        </p>
        <p className="mt-2 text-sm leading-6 text-ink/65">
          {section} has no questions set up for this company. Use Exit exam at the bottom left to pick another section, or ask your placement team to add questions.
        </p>
      </div>
    </div>
  );
}
