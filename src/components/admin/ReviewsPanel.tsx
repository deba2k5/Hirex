import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader, MessageSquareWarning, RefreshCw, Scale, Sparkles, UserCheck } from 'lucide-react';
import { reviewsApi, type ReviewAnswer, type ReviewRequest, type SessionReview } from '@/lib/reviews';

const fmt = (v: string) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** One AI-marked answer: the key points, the AI's mark and feedback, and a form to set a reviewer's score. */
function AnswerReview({ a, sessionId, final, onSaved }: { a: ReviewAnswer; sessionId: string; final: boolean; onSaved: () => void }) {
  const [score, setScore] = useState(String(a.override?.score ?? a.aiScore ?? 0));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await reviewsApi.override(sessionId, { questionId: a.questionId, score: Number(score), reason });
      setReason('');
      onSaved();
    } catch (e) {
      setError(errText(e, 'Could not save the score.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-2xl border border-white/[.08] bg-ink-950/50 p-5">
      <p className="text-[.92rem] leading-relaxed text-ivory">{a.prompt}</p>
      {a.keyPoints && <p className="mt-2 text-[.8rem] text-white/50"><span className="text-white/35">Key points: </span>{a.keyPoints}</p>}
      <p className="mt-3 whitespace-pre-wrap rounded-xl border border-white/[.06] bg-white/[.02] p-3 text-[.85rem] text-white/75">{a.answer || <span className="text-white/35">Not answered</span>}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[.78rem]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-white/65"><Sparkles className="h-3 w-3" /> {a.reviewable ? 'AI mark' : 'Exact mark'} {a.aiScore ?? 0}/{a.maxScore}</span>
        {a.override && <span className="inline-flex items-center gap-1.5 rounded-full border border-volt/40 bg-volt/10 px-3 py-1 text-volt"><UserCheck className="h-3 w-3" /> Reviewer {a.override.score}/{a.maxScore}</span>}
      </div>
      {a.aiFeedback && <p className="mt-2 text-[.8rem] text-white/50"><span className="text-white/35">AI feedback: </span>{a.aiFeedback}</p>}
      {a.override && <p className="mt-2 text-[.8rem] text-white/50"><span className="text-white/35">Reason ({a.override.by ?? 'reviewer'}, {fmt(a.override.at)}): </span>{a.override.reason}</p>}
      {a.reviewable && final && (
        <form className="mt-4 grid gap-2 sm:grid-cols-[6rem_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="sr-only" htmlFor={`score-${a.questionId}`}>New score out of {a.maxScore}</label>
          <input id={`score-${a.questionId}`} type="number" min={0} max={a.maxScore} step={0.5} value={score} onChange={(e) => setScore(e.target.value)} className="rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.85rem] text-ivory outline-none focus:border-volt/50" />
          <label className="sr-only" htmlFor={`reason-${a.questionId}`}>Reason for the change</label>
          <input id={`reason-${a.questionId}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the change (kept on record)" className="rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.85rem] text-ivory outline-none placeholder:text-white/30 focus:border-volt/50" />
          <button type="submit" disabled={busy || reason.trim().length < 5} className="lx-btn-gold inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy ? <Loader className="h-4 w-4 animate-spin" /> : <Scale className="h-4 w-4" />} Set score</button>
          {error && <p role="alert" className="text-[.78rem] text-red-200 sm:col-span-3">{error}</p>}
        </form>
      )}
    </li>
  );
}

function ResolveForm({ request, onDone }: { request: ReviewRequest; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'upheld' | 'changed'>('');
  const [error, setError] = useState('');
  const resolve = async (decision: 'upheld' | 'changed') => {
    setBusy(decision);
    setError('');
    try {
      await reviewsApi.resolve(request.id, { decision, note });
      onDone();
    } catch (e) {
      setError(errText(e, 'Could not resolve the request.'));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="mt-3 space-y-2">
      <label className="sr-only" htmlFor={`note-${request.id}`}>Message to the candidate</label>
      <textarea id={`note-${request.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What was decided, in words the candidate will see" className="w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.85rem] text-ivory outline-none placeholder:text-white/30 focus:border-volt/50" />
      <div className="flex flex-wrap gap-2">
        <button disabled={!!busy || note.trim().length < 5} onClick={() => void resolve('upheld')} className="lx-btn-glass inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[.78rem] disabled:opacity-40">{busy === 'upheld' && <Loader className="h-3.5 w-3.5 animate-spin" />} Keep the score</button>
        <button disabled={!!busy || note.trim().length < 5} onClick={() => void resolve('changed')} className="lx-btn-gold inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[.78rem] disabled:opacity-40">{busy === 'changed' && <Loader className="h-3.5 w-3.5 animate-spin" />} Score was changed</button>
      </div>
      {error && <p role="alert" className="text-[.78rem] text-red-200">{error}</p>}
    </div>
  );
}

/** The review queue: candidates' requests, and every AI-marked answer of the chosen attempt. */
export default function ReviewsPanel() {
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [requests, setRequests] = useState<ReviewRequest[] | null>(null);
  const [openCount, setOpenCount] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [review, setReview] = useState<SessionReview | null>(null);
  const [error, setError] = useState('');

  const loadQueue = useCallback(async () => {
    try {
      const r = await reviewsApi.queue(status);
      setRequests(r.requests);
      setOpenCount(r.open);
      setError('');
    } catch (e) {
      setError(errText(e, 'Could not load review requests.'));
    }
  }, [status]);
  const loadSession = useCallback(async (sessionId: string) => {
    try {
      setReview(await reviewsApi.session(sessionId));
    } catch (e) {
      setError(errText(e, 'Could not load this attempt.'));
    }
  }, []);

  useEffect(() => { void loadQueue(); }, [loadQueue]);
  useEffect(() => { if (selected) void loadSession(selected); else setReview(null); }, [selected, loadSession]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-4">
        <div className="flex items-center gap-2">
          {(['open', 'resolved'] as const).map((s) => (
            <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className={`rounded-full border px-4 py-1.5 text-[.78rem] ${status === s ? 'border-volt/50 bg-volt/10 text-volt' : 'border-white/10 text-white/55 hover:text-ivory'}`}>
              {s === 'open' ? `Open (${openCount})` : 'Resolved'}
            </button>
          ))}
          <button onClick={() => void loadQueue()} className="ml-auto text-white/40 hover:text-ivory" aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.8rem] text-red-200">{error}</p>}
        {!requests ? (
          <p className="flex items-center gap-2 p-6 text-sm text-white/45"><Loader className="h-4 w-4 animate-spin" /> Loading…</p>
        ) : requests.length === 0 ? (
          <p className="p-6 text-center text-[.85rem] text-white/45">{status === 'open' ? 'No review requests are waiting.' : 'No resolved requests yet.'}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {requests.map((r) => (
              <li key={r.id}>
                <button onClick={() => setSelected(r.sessionId)} aria-current={selected === r.sessionId} className={`w-full rounded-xl border p-3 text-left transition ${selected === r.sessionId ? 'border-volt/40 bg-volt/[.05]' : 'border-white/[.07] hover:border-white/20'}`}>
                  <span className="block truncate text-[.85rem] text-ivory">{r.candidate?.name || r.candidate?.email}</span>
                  <span className="block truncate text-[.72rem] text-white/40">{r.exam ?? 'Assessment'} · {fmt(r.createdAt)}</span>
                  <span className="mt-1 line-clamp-2 block text-[.78rem] text-white/60">{r.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
        {!selected ? (
          <div className="grid place-items-center p-12 text-center text-white/45">
            <MessageSquareWarning className="h-8 w-8 text-white/25" />
            <p className="mt-3 max-w-sm text-[.88rem]">Choose a request to see the answers, the AI's marks and feedback. A score changes only when you set it here, and the AI's mark stays on record.</p>
          </div>
        ) : !review ? (
          <p className="flex items-center gap-2 text-sm text-white/45"><Loader className="h-4 w-4 animate-spin" /> Loading attempt…</p>
        ) : (
          <div className="space-y-5">
            <div>
              <h3 className="text-xl text-ivory">{review.candidate.name || review.candidate.email}</h3>
              <p className="text-[.8rem] text-white/45">{review.session.examTitle ?? review.session.section} · {review.session.pct ?? 0}%{review.session.reviewedAt ? ` · reviewed ${fmt(review.session.reviewedAt)}` : ''}</p>
            </div>
            {review.requests.length > 0 && (
              <ul className="space-y-3">
                {review.requests.map((r) => (
                  <li key={r.id} className="rounded-2xl border border-signal-amber/25 bg-signal-amber/[.05] p-4">
                    <p className="text-[.72rem] uppercase tracking-[.14em] text-signal-amber">{r.status === 'open' ? 'Candidate asks' : `Resolved: ${r.decision === 'changed' ? 'score changed' : 'score kept'}`}</p>
                    <p className="mt-1 text-[.85rem] text-white/80">{r.message}</p>
                    {r.questionId && <p className="mt-1 text-[.72rem] text-white/40">About: {review.answers.find((a) => a.questionId === r.questionId)?.prompt.slice(0, 90) ?? 'one answer'}</p>}
                    {r.status === 'open' ? <ResolveForm request={r} onDone={() => { void loadQueue(); void loadSession(review.session.id); }} /> : r.resolutionNote && <p className="mt-2 flex items-start gap-1.5 text-[.8rem] text-white/60"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-volt" /> {r.resolutionNote}</p>}
                  </li>
                ))}
              </ul>
            )}
            <ul className="space-y-3">
              {review.answers.map((a) => <AnswerReview key={a.questionId} a={a} sessionId={review.session.id} final={review.session.final} onSaved={() => void loadSession(review.session.id)} />)}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
