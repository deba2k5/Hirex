import { useState } from 'react';
import { CheckCircle2, MessageSquareText, ShieldAlert, XCircle } from 'lucide-react';
import { apiPost, apiPut } from '@/lib/api';

export interface Flag {
  id: string;
  type: string;
  severity: string;
  message?: string;
  createdAt?: string;
  review?: { status: 'confirmed' | 'dismissed'; note: string; at?: string } | null;
  explanation?: { text: string; at?: string } | null;
}

const label = (t: string) => t.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const NOTE_MAX = 1000;

/**
 * Integrity flags with their review. The candidate may explain a flag until it is reviewed;
 * a recruiter confirms or dismisses it (a dismissal needs a reason and stops the flag counting).
 */
export default function FlagList({ flags, sessionId, mode, compact = false, onChange }: {
  flags: Flag[];
  sessionId: string;
  mode: 'candidate' | 'recruiter';
  compact?: boolean;
  onChange?: (flags: Flag[]) => void;
}) {
  const [list, setList] = useState(flags);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const replace = (f: Flag) => {
    const next = list.map((x) => (x.id === f.id ? f : x));
    setList(next);
    onChange?.(next);
    setOpen(null);
    setText('');
  };
  const run = async (fn: () => Promise<{ flag: Flag }>) => {
    setBusy(true);
    setError('');
    try {
      replace((await fn()).flag);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  };
  const explain = (f: Flag) => run(() => apiPut<{ flag: Flag }>(`/api/exam/sessions/${sessionId}/flags/${f.id}/explanation`, { text }));
  const review = (f: Flag, decision: 'confirmed' | 'dismissed') => run(() => apiPost<{ flag: Flag }>(`/api/admin/flags/${f.id}/review`, { decision, note: text }));

  const counting = list.filter((f) => f.review?.status !== 'dismissed').length;
  const small = compact ? 'text-[.75rem]' : 'text-sm';

  return (
    <div>
      {mode === 'recruiter' && (
        <p className="mb-2 text-[.72rem] text-white/45">{counting} of {list.length} flag{list.length === 1 ? '' : 's'} count · dismissed flags stay on record</p>
      )}
      <ul className={compact ? 'space-y-2' : 'divide-y divide-white/10'}>
        {list.map((f) => {
          const dismissed = f.review?.status === 'dismissed';
          const editing = open === f.id;
          return (
            <li key={f.id} className={`${compact ? '' : 'py-3'} ${small}`}>
              <div className="flex items-start gap-2">
                <ShieldAlert className={`mt-0.5 h-4 w-4 shrink-0 ${dismissed ? 'text-white/30' : f.severity === 'critical' || f.severity === 'high' ? 'text-signal-red' : 'text-signal-amber'}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className={dismissed ? 'text-white/40 line-through' : 'text-white/75'}>
                    <span className="font-medium">{label(f.type)}</span>{f.message ? ` · ${f.message}` : ''}
                  </p>
                  {f.explanation && (
                    <p className="mt-1 flex gap-1.5 text-white/60"><MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span><span className="text-white/40">{mode === 'candidate' ? 'Your explanation: ' : 'Candidate says: '}</span>{f.explanation.text}</span></p>
                  )}
                  {f.review && (
                    <p className={`mt-1 flex gap-1.5 ${dismissed ? 'text-volt/80' : 'text-signal-red/90'}`}>
                      {dismissed ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      <span>{dismissed ? 'Dismissed by the recruiter' : 'Confirmed by the recruiter'}{f.review.note ? `: ${f.review.note}` : ''}</span>
                    </p>
                  )}

                  {!editing && mode === 'candidate' && !f.review && (
                    <button onClick={() => { setOpen(f.id); setText(f.explanation?.text ?? ''); setError(''); }} className="mt-1.5 text-[.78rem] text-white/55 underline-offset-4 hover:text-ivory hover:underline">
                      {f.explanation ? 'Edit your explanation' : 'Explain this'}
                    </button>
                  )}
                  {!editing && mode === 'recruiter' && (
                    <button onClick={() => { setOpen(f.id); setText(f.review?.note ?? ''); setError(''); }} className="mt-1.5 text-[.75rem] text-white/55 underline-offset-4 hover:text-ivory hover:underline">
                      {f.review ? 'Change decision' : 'Review this flag'}
                    </button>
                  )}

                  {editing && (
                    <div className="mt-2 space-y-2">
                      <label className="sr-only" htmlFor={`flag-note-${f.id}`}>{mode === 'candidate' ? 'Your explanation' : 'Reason'}</label>
                      <textarea
                        id={`flag-note-${f.id}`}
                        value={text}
                        maxLength={NOTE_MAX}
                        rows={3}
                        onChange={(e) => setText(e.target.value)}
                        placeholder={mode === 'candidate' ? 'What happened? For example: a family member walked into the room.' : 'Reason (required to dismiss)'}
                        className="w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.85rem] text-ivory outline-none focus:border-volt/50"
                      />
                      {error && <p role="alert" className="text-[.78rem] text-red-200">{error}</p>}
                      <div className="flex flex-wrap gap-2">
                        {mode === 'candidate' ? (
                          <button disabled={busy || !text.trim()} onClick={() => void explain(f)} className="lx-btn-gold h-8 rounded-full px-4 text-[.78rem] disabled:opacity-40">Send explanation</button>
                        ) : (
                          <>
                            <button disabled={busy} onClick={() => void review(f, 'confirmed')} className="h-8 rounded-full border border-signal-red/40 px-4 text-[.78rem] text-signal-red hover:bg-signal-red/10 disabled:opacity-40">Confirm flag</button>
                            <button disabled={busy || !text.trim()} onClick={() => void review(f, 'dismissed')} className="h-8 rounded-full border border-volt/40 px-4 text-[.78rem] text-volt hover:bg-volt/10 disabled:opacity-40">Dismiss flag</button>
                          </>
                        )}
                        <button onClick={() => setOpen(null)} className="h-8 px-3 text-[.78rem] text-white/50 hover:text-ivory">Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
