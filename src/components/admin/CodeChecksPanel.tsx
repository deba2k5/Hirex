import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileCode2, GitCompareArrows, History, Loader, ShieldAlert, ShieldCheck } from 'lucide-react';
import { codeChecksApi, duration, MATCH, replayApi, type CodeQuestion, type PairDetail, type QuestionCheck, type SimilarPair, type SubmissionRow } from '@/lib/codeChecks';
import CodeReplay from './CodeReplay';
import { placementApi } from '@/lib/placement';

const field = 'h-10 rounded-xl border border-white/10 bg-ink-950/70 px-3 text-[.85rem] text-ivory outline-none focus:border-volt/60';
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const tests = (s: { passed: number | null; total: number | null }) => (s.total ? `${s.passed}/${s.total} tests` : 'not run');

function ReviewBadge({ review }: { review: SimilarPair['review'] }) {
  if (!review) return <span className="text-[.72rem] text-white/40">Not reviewed</span>;
  return review.decision === 'confirmed'
    ? <span className="inline-flex items-center gap-1 rounded-full border border-signal-red/40 bg-signal-red/10 px-2 py-0.5 text-[.7rem] text-red-200"><ShieldAlert className="h-3 w-3" /> Confirmed</span>
    : <span className="inline-flex items-center gap-1 rounded-full border border-volt/40 bg-volt/10 px-2 py-0.5 text-[.7rem] text-volt"><ShieldCheck className="h-3 w-3" /> Cleared</span>;
}

function ReplayButton({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[.75rem] text-white/75 hover:border-white/30 hover:text-ivory"><History className="h-3.5 w-3.5" /> Replay</button>;
}

/** One program with its line numbers; lines shared with the other program are highlighted. */
function CodePane({ side, label, onReplay }: { side: PairDetail['a']; label: string; onReplay: () => void }) {
  const lines = side.code.replace(/\r\n?/g, '\n').split('\n');
  const marked = new Set(side.matchedLines);
  return (
    <div className="min-w-0 rounded-2xl border border-white/[.08] bg-ink-900/70">
      <div className="flex items-start justify-between gap-3 border-b border-white/[.06] px-4 py-3">
        <div className="min-w-0">
          <p className="sx-eyebrow text-[.58rem] text-white/40">{label}</p>
          <p className="text-[.92rem] text-ivory">{side.name || side.email}</p>
          <p className="text-[.72rem] text-white/45">{[side.email, side.branch, side.language, tests(side), when(side.submittedAt)].filter(Boolean).join(' · ')}</p>
        </div>
        <ReplayButton onClick={onReplay} />
      </div>
      <pre className="max-h-[60vh] overflow-auto py-2 text-[.76rem] leading-[1.55]" aria-label={`${label} code`}>
        <code>
          {lines.map((l, i) => {
            const hit = marked.has(i + 1);
            return (
              <div key={i} className={`flex ${hit ? 'bg-signal-amber/[.13]' : ''}`}>
                <span className={`sx-mono w-10 shrink-0 select-none pr-3 text-right ${hit ? 'text-signal-amber' : 'text-white/25'}`}>{i + 1}</span>
                <span className={`whitespace-pre pr-4 ${hit ? 'text-ivory' : 'text-white/70'}`}>{l || ' '}</span>
                {hit && <span className="sr-only">(shared)</span>}
              </div>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

function PairView({ questionId, pair, onBack, onDecided }: { questionId: string; pair: SimilarPair; onBack: () => void; onDecided: () => void }) {
  const [data, setData] = useState<PairDetail | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'confirmed' | 'cleared'>('');
  const [error, setError] = useState('');
  const [replay, setReplay] = useState<string | null>(null);
  const load = useCallback(() => codeChecksApi.pair(questionId, pair.a.submissionId, pair.b.submissionId).then(setData).catch((e) => setError(errText(e, 'Could not load the pair.'))), [questionId, pair]);
  useEffect(() => { void load(); }, [load]);

  const decide = async (decision: 'confirmed' | 'cleared') => {
    if (decision === 'confirmed' && !window.confirm('Confirm this match? Both attempts get an integrity flag, which each candidate can see and explain.')) return;
    setBusy(decision);
    setError('');
    try {
      await codeChecksApi.decide(questionId, { a: pair.a.submissionId, b: pair.b.submissionId, decision, note, score: data?.score ?? pair.score });
      setNote('');
      await load();
      onDecided();
    } catch (e) {
      setError(errText(e, 'Could not save the decision.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.82rem] text-white/55 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All pairs</button>
      {!data ? (error ? <p role="alert" className="text-sm text-red-200">{error}</p> : <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>) : (
        <>
          <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
            <div>
              <p className="sx-eyebrow text-[.6rem] text-volt">{data.question.title}</p>
              <p className="mt-1 text-2xl text-ivory"><span className="sx-mono">{data.score}%</span> shared structure</p>
              <p className="mt-1 max-w-2xl text-[.8rem] text-white/50">{data.aPct}% of A's fingerprints appear in B, and {data.bPct}% of B's in A. Highlighted lines carry the shared fingerprints. Names, comments, strings, numbers and layout are ignored, and so is code in the starter template or common to most of the batch.</p>
            </div>
            <ReviewBadge review={data.review} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <CodePane side={data.a} label="Student A" onReplay={() => setReplay(data.a.submissionId)} />
            <CodePane side={data.b} label="Student B" onReplay={() => setReplay(data.b.submissionId)} />
          </div>

          <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
            <h3 className="text-lg text-ivory">Your decision</h3>
            <p className="mt-1 text-[.8rem] text-white/50">A high score can also mean a standard solution to a short problem. Confirming adds an integrity flag to both attempts, which each candidate can explain. Clearing dismisses any flag this pair added. Either way, the decision goes into the audit log.</p>
            {data.review && <p className="mt-3 text-[.8rem] text-white/60"><span className="text-white/40">Last decision ({when(data.review.at)}): </span>{data.review.decision}{data.review.note ? ` · ${data.review.note}` : ''}</p>}
            <label className="mt-3 block text-[.72rem] text-white/50" htmlFor="pair-note">Note (required to clear)</label>
            <textarea id="pair-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder="For example: both follow the standard textbook solution" className="mt-1 w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.85rem] text-ivory outline-none focus:border-volt/50" />
            {error && <p role="alert" className="mt-2 text-[.8rem] text-red-200">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={Boolean(busy)} onClick={() => void decide('confirmed')} className="inline-flex h-10 items-center gap-2 rounded-full border border-signal-red/40 px-5 text-[.82rem] text-red-200 hover:bg-signal-red/10 disabled:opacity-40">{busy === 'confirmed' ? <Loader className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />} Confirm match</button>
              <button disabled={Boolean(busy) || !note.trim()} onClick={() => void decide('cleared')} className="inline-flex h-10 items-center gap-2 rounded-full border border-volt/40 px-5 text-[.82rem] text-volt hover:bg-volt/10 disabled:opacity-40">{busy === 'cleared' ? <Loader className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Clear match</button>
            </div>
          </section>
        </>
      )}
      {replay && <CodeReplay questionId={questionId} submissionId={replay} onClose={() => setReplay(null)} />}
    </div>
  );
}

/** Every student's latest submission, with what their edit recording shows. */
function SubmissionsView({ id, branch }: { id: string; branch: string }) {
  const [rows, setRows] = useState<SubmissionRow[] | null>(null);
  const [error, setError] = useState('');
  const [replay, setReplay] = useState<string | null>(null);
  useEffect(() => { replayApi.submissions(id, branch || undefined).then((d) => setRows(d.submissions)).catch((e) => setError(errText(e, 'Could not load submissions.'))); }, [id, branch]);
  if (!rows) return error ? <p role="alert" className="text-sm text-red-200">{error}</p> : <div className="flex justify-center py-12 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>;
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/[.08] bg-ink-900/70 p-4">
      <p className="mb-3 text-[.75rem] text-white/45">Sorted by how much of each answer was pasted in. Pasting is not wrong in itself (moving your own code, the starter template), so replay before deciding.</p>
      <table className="w-full min-w-[760px] text-left text-[.82rem]">
        <thead className="text-[.72rem] text-white/40">
          <tr><th className="py-2 pr-3 font-normal">Student</th><th className="py-2 pr-3 font-normal">Tests</th><th className="py-2 pr-3 font-normal">Time writing</th><th className="w-[22%] py-2 pr-3 font-normal">Pasted</th><th className="py-2 pr-3 font-normal">Large pastes</th><th className="py-2 font-normal"><span className="sr-only">Replay</span></th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.submissionId} className="border-t border-white/[.06]">
              <td className="py-2.5 pr-3"><p className="text-ivory">{r.name || r.email}</p><p className="text-[.72rem] text-white/40">{[r.branch, r.language, when(r.submittedAt)].filter(Boolean).join(' · ')}</p></td>
              <td className="sx-mono pr-3 text-white/70">{r.total ? `${r.passed}/${r.total}` : '—'}</td>
              {r.recording ? (
                <>
                  <td className="sx-mono pr-3 text-white/70">{duration(r.recording.activeMs)}</td>
                  <td className="pr-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[.06]"><div className="h-full rounded-full bg-signal-amber" style={{ width: `${r.recording.pastedPct}%` }} /></div>
                      <span className="sx-mono w-10 text-right text-ivory">{r.recording.pastedPct}%</span>
                    </div>
                  </td>
                  <td className="sx-mono pr-3 text-white/70">{r.recording.pastes}{r.recording.largestPaste >= 40 ? <span className="text-white/40"> · max {r.recording.largestPaste}</span> : ''}</td>
                </>
              ) : <td colSpan={3} className="pr-3 text-[.75rem] text-white/40">No recording</td>}
              <td className="text-right"><ReplayButton onClick={() => setReplay(r.submissionId)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {replay && <CodeReplay questionId={id} submissionId={replay} onClose={() => setReplay(null)} />}
    </div>
  );
}

function QuestionView({ id, branch, onBack }: { id: string; branch: string; onBack: () => void }) {
  const [data, setData] = useState<QuestionCheck | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<SimilarPair | null>(null);
  const [show, setShow] = useState<'all' | 'open'>('all');
  const [mode, setMode] = useState<'pairs' | 'submissions'>('pairs');
  const load = useCallback(() => codeChecksApi.question(id, branch || undefined).then(setData).catch((e) => setError(errText(e, 'Could not run the check.'))), [id, branch]);
  useEffect(() => { void load(); }, [load]);
  const pairs = useMemo(() => (data ? data.pairs.filter((p) => show === 'all' || !p.review) : []), [data, show]);

  if (open) return <PairView questionId={id} pair={open} onBack={() => setOpen(null)} onDecided={() => void load()} />;
  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.82rem] text-white/55 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All questions</button>
      {!data ? (error ? <p role="alert" className="text-sm text-red-200">{error}</p> : <div className="flex flex-col items-center gap-2 py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /><span className="text-[.8rem]">Comparing every pair of submissions…</span></div>) : (
        <>
          <section className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
            <p className="sx-eyebrow text-[.6rem] text-volt">{data.question.topic || 'Coding'}</p>
            <h3 className="mt-1 text-xl text-ivory">{data.question.title}</h3>
            <p className="mt-2 text-[.8rem] text-white/50">
              {data.compared} final submissions compared{data.languages.length ? ` (${data.languages.join(', ')})` : ''}; only pairs in the same language, from different students. {data.tooShort > 0 && `${data.tooShort} too short to compare reliably. `}Pairs from {data.thresholds.report}% are listed: {data.thresholds.medium}% and up is medium, {data.thresholds.high}% and up is high.
            </p>
          </section>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="mr-3 flex rounded-full border border-white/10 p-0.5" role="group" aria-label="View">
              {([['pairs', 'Similar pairs'], ['submissions', 'All submissions']] as const).map(([k, l]) => (
                <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-full px-3 py-1 text-[.75rem] ${mode === k ? 'bg-white/10 text-ivory' : 'text-white/55 hover:text-ivory'}`}>{l}</button>
              ))}
            </div>
            {mode === 'pairs' && ([['all', `All pairs · ${data.pairs.length}`], ['open', `Not reviewed · ${data.pairs.filter((p) => !p.review).length}`]] as const).map(([k, l]) => (
              <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} className={`rounded-full border px-3 py-1 text-[.75rem] ${show === k ? 'border-volt/50 bg-volt/15 text-volt' : 'border-white/10 text-white/60 hover:text-ivory'}`}>{l}</button>
            ))}
          </div>
          {mode === 'submissions' ? <SubmissionsView id={id} branch={branch} /> : pairs.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 p-10 text-center">
              <ShieldCheck className="h-8 w-8 text-volt/60" />
              <p className="text-[.9rem] text-white/60">{data.pairs.length ? 'Every pair has been reviewed.' : `No pairs share ${data.thresholds.report}% or more of their structure.`}</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/[.08] bg-ink-900/70 p-4">
              <table className="w-full min-w-[760px] text-left text-[.82rem]">
                <thead className="text-[.72rem] text-white/40">
                  <tr><th className="py-2 pr-3 font-normal">Student A</th><th className="py-2 pr-3 font-normal">Student B</th><th className="w-[22%] py-2 pr-3 font-normal">Shared</th><th className="py-2 pr-3 font-normal">Review</th><th className="py-2 font-normal"><span className="sr-only">Open</span></th></tr>
                </thead>
                <tbody>
                  {pairs.map((p) => (
                    <tr key={`${p.a.submissionId}:${p.b.submissionId}`} className="border-t border-white/[.06]">
                      {[p.a, p.b].map((s) => (
                        <td key={s.submissionId} className="py-2.5 pr-3"><p className="text-ivory">{s.name || s.email}</p><p className="text-[.72rem] text-white/40">{[s.branch, s.language, tests(s)].filter(Boolean).join(' · ')}</p></td>
                      ))}
                      <td className="pr-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[.06]"><div className={`h-full rounded-full ${p.level === 'high' ? 'bg-signal-red' : p.level === 'medium' ? 'bg-signal-amber' : 'bg-white/40'}`} style={{ width: `${p.score}%` }} /></div>
                          <span className="sx-mono w-10 text-right text-ivory">{p.score}%</span>
                          <span className={`w-[4.25rem] rounded-full border px-1.5 py-0.5 text-center text-[.64rem] ${MATCH[p.level].tone}`}>{MATCH[p.level].label}</span>
                        </div>
                      </td>
                      <td className="pr-3"><ReviewBadge review={p.review} /></td>
                      <td className="text-right"><button onClick={() => setOpen(p)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[.75rem] text-white/75 hover:border-white/30 hover:text-ivory"><GitCompareArrows className="h-3.5 w-3.5" /> Compare</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Code similarity checks: pick a coding question, see the closest pairs, compare and decide. */
export default function CodeChecksPanel() {
  const [list, setList] = useState<CodeQuestion[] | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(() => {
    setList(null);
    codeChecksApi.questions(branch || undefined).then((r) => setList(r.questions)).catch((e) => setError(errText(e, 'Could not load coding questions.')));
  }, [branch]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { placementApi.dashboard({}).then((d) => setBranches(d.options.branches)).catch(() => {}); }, []);

  if (openId) return <QuestionView id={openId} branch={branch} onBack={() => { setOpenId(null); void load(); }} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-[.85rem] text-white/50">Each coding question's final submissions are compared pair by pair. Renaming variables, reformatting or changing comments does not hide a copy. Replay any submission to see how it was written. Nothing is flagged until you confirm a match.</p>
        {branches.length > 0 && (
          <label className="text-[.7rem] text-white/45">Department
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className={`${field} mt-1 block w-44`}>
              <option value="">All students</option>
              {branches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-sm text-red-200">{error}</p>}
      {!list ? <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>
        : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 p-12 text-center">
            <FileCode2 className="h-8 w-8 text-white/30" />
            <p className="text-[.9rem] text-white/60">No code submissions yet. They appear here once students run their code against the tests in Coding I or II.</p>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {list.map((q) => (
              <li key={q.id}>
                <button onClick={() => setOpenId(q.id)} className="w-full rounded-2xl border border-white/[.08] bg-ink-900/70 p-5 text-left transition hover:border-white/20">
                  <p className="sx-eyebrow text-[.6rem] text-volt">{q.topic || 'Coding'}</p>
                  <p className="mt-1 text-[1rem] text-ivory">{q.title}</p>
                  <p className="mt-3 text-[.78rem] text-white/55">
                    <span className="sx-mono text-ivory">{q.students}</span> student{q.students === 1 ? '' : 's'} · last {when(q.lastSubmittedAt)}
                    {(q.reviewed.confirmed || q.reviewed.cleared) ? ` · ${q.reviewed.confirmed ?? 0} confirmed, ${q.reviewed.cleared ?? 0} cleared` : ''}
                  </p>
                  {q.students < 2 && <p className="mt-1 text-[.72rem] text-white/40">One student so far: replay only, nothing to compare.</p>}
                </button>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
