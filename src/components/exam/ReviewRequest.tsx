import { useState } from 'react';
import { CheckCircle2, Clock, Loader, MessageSquare } from 'lucide-react';
import { reviewsApi, type ReviewRequest } from '@/lib/reviews';

/** A candidate's "ask for a review" control for one answer, and what happened to the request. */
export default function ReviewRequestControl({ sessionId, questionId, existing, onRequested }: {
  sessionId: string;
  questionId: string;
  existing: ReviewRequest | undefined;
  onRequested: (r: ReviewRequest) => void;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (existing?.status === 'open') {
    return <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-signal-amber"><Clock className="h-3.5 w-3.5" /> Review requested. An examiner will look at this answer.</p>;
  }
  if (existing?.status === 'resolved') {
    return (
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[.02] p-3 text-[12px] text-white/65">
        <p className="inline-flex items-center gap-1.5 text-ivory"><CheckCircle2 className="h-3.5 w-3.5 text-volt" /> Review complete: {existing.decision === 'changed' ? 'your score was changed' : 'your score was kept'}.</p>
        {existing.resolutionNote && <p className="mt-1">{existing.resolutionNote}</p>}
      </div>
    );
  }
  if (!open) {
    return <button onClick={() => setOpen(true)} className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-white/50 underline-offset-4 hover:text-ivory hover:underline"><MessageSquare className="h-3.5 w-3.5" /> Ask for a review of this mark</button>;
  }
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await reviewsApi.request({ sessionId, questionId, message });
      onRequested(r.request);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <label htmlFor={`review-${questionId}`} className="block text-[12px] text-white/55">What should the examiner look at again? Your score changes only if they decide it should.</label>
      <textarea id={`review-${questionId}`} value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={2000} className="w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-sm text-ivory outline-none focus:border-volt/50" />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || message.trim().length < 10} className="lx-btn-gold inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[12px] disabled:opacity-40">{busy && <Loader className="h-3.5 w-3.5 animate-spin" />} Send request</button>
        <button type="button" onClick={() => setOpen(false)} className="text-[12px] text-white/45 hover:text-ivory">Cancel</button>
      </div>
      {error && <p role="alert" className="text-[12px] text-red-200">{error}</p>}
    </form>
  );
}
