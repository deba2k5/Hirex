import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ClipboardPaste, Loader, Pause, Play, SkipForward, X } from 'lucide-react';
import { duration, replayApi, type EditKind, type ReplayData } from '@/lib/codeChecks';

const IDLE_CAP = 2000;   // playback shortens any pause to this
const CHECKPOINT = 100;  // a stored document every N events
const SPEEDS = [1, 4, 16] as const;
const KIND: Record<EditKind, string> = { i: 'Typed', p: 'Pasted', x: 'Dropped in', d: 'Deleted', u: 'Undo / redo', s: 'Set by the app' };

const apply = (doc: string, from: number, to: number, text: string, kind: EditKind) => {
  if (kind === 's') return text; // set by the app: the whole document
  const a = Math.min(from, doc.length);
  const b = Math.min(Math.max(to, a), doc.length);
  return doc.slice(0, a) + text + doc.slice(b);
};

/** Replays how one submission was written, edit by edit, with pastes marked on the timeline. */
export default function CodeReplay({ questionId, submissionId, onClose }: { questionId: string; submissionId: string; onClose: () => void }) {
  const [data, setData] = useState<ReplayData | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(-1); // -1: before the first edit
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);
  const clock = useRef(0);

  useEffect(() => {
    replayApi.replay(questionId, submissionId).then((d) => { setData(d); setIndex(d.events.length - 1); }).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the replay.'));
  }, [questionId, submissionId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const events = useMemo(() => data?.events ?? [], [data]);
  // Playback time with long pauses shortened, and a document checkpoint every CHECKPOINT events.
  const { play, total, checkpoints } = useMemo(() => {
    const play: number[] = [];
    const checkpoints: string[] = [];
    let t = 0;
    let doc = '';
    events.forEach((e, i) => {
      if (i > 0) t += Math.min(IDLE_CAP, Math.max(0, e[0] - events[i - 1][0]));
      play.push(t);
      if (i % CHECKPOINT === 0) checkpoints.push(doc);
      doc = apply(doc, e[1], e[2], e[3], e[4]);
    });
    return { play, total: t, checkpoints };
  }, [events]);

  const docAt = useCallback((i: number) => {
    if (i < 0) return '';
    const base = Math.floor(i / CHECKPOINT);
    let doc = checkpoints[base] ?? '';
    for (let j = base * CHECKPOINT; j <= i; j++) doc = apply(doc, events[j][1], events[j][2], events[j][3], events[j][4]);
    return doc;
  }, [checkpoints, events]);

  const doc = useMemo(() => docAt(index), [docAt, index]);
  const current = index >= 0 ? events[index] : null;

  // Lines the current edit touched, highlighted in the code view.
  const marked = useMemo(() => {
    if (!current || current[4] === 's') return null;
    const first = doc.slice(0, Math.min(current[1], doc.length)).split('\n').length;
    const last = first + current[3].split('\n').length - 1;
    return { first, last, paste: current[4] === 'p' || current[4] === 'x' };
  }, [current, doc]);

  const seek = useCallback((t: number) => {
    clock.current = t;
    let lo = 0, hi = play.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (play[mid] <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    setIndex(ans);
  }, [play]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = clock.current + (now - last) * speed;
      last = now;
      if (next >= total) { seek(total); setPlaying(false); return; }
      seek(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total, seek]);

  const toggle = () => {
    if (!playing && index >= events.length - 1) seek(0);
    else if (!playing) clock.current = index >= 0 ? play[index] : 0;
    setPlaying((p) => !p);
  };
  const step = (d: number) => {
    setPlaying(false);
    const i = Math.max(-1, Math.min(events.length - 1, index + d));
    clock.current = i >= 0 ? play[i] : 0;
    setIndex(i);
  };
  const jump = (i: number) => { setPlaying(false); clock.current = play[i]; setIndex(i); };

  const s = data?.summary;
  const lines = doc.split('\n');
  const progress = total ? ((index >= 0 ? play[index] : 0) / total) * 100 : 0;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-ink-950/85 p-4 backdrop-blur-sm sm:p-8" role="dialog" aria-modal="true" aria-label="Code replay" onClick={onClose}>
      <div className="w-full max-w-5xl rounded-3xl border border-white/10 bg-ink-900 p-5 shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="sx-eyebrow text-[.6rem] text-volt">Code replay</p>
            <h3 className="mt-1 text-xl text-ivory">{data ? `${data.student.name || data.student.email} · ${data.question.title}` : 'Loading…'}</h3>
            {data && <p className="text-[.75rem] text-white/45">{[data.student.email, data.student.branch, data.submission.language, data.submission.total ? `${data.submission.passed}/${data.submission.total} tests` : null].filter(Boolean).join(' · ')}</p>}
          </div>
          <button onClick={onClose} aria-label="Close replay" className="rounded-full border border-white/10 p-2 text-white/60 hover:text-ivory"><X className="h-4 w-4" /></button>
        </div>

        {!data ? (error ? <p role="alert" className="mt-6 text-sm text-red-200">{error}</p> : <div className="flex justify-center py-20 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>)
          : !data.recorded ? (
            <div className="mt-6 rounded-2xl border border-dashed border-white/10 p-10 text-center text-[.88rem] text-white/55">
              No edits were recorded for this submission. It may have been written before code replay was added, or in a browser that could not send the recording.
            </div>
          ) : (
            <>
              <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ['Time writing', duration(s!.activeMs), `over ${duration(s!.durationMs)}`],
                  ['Typed', `${s!.typed.toLocaleString()}`, 'characters'],
                  ['Pasted', `${s!.pasted.toLocaleString()}`, `${s!.pastedPct}% of what went in`],
                  ['Large pastes', String(s!.pastes.length), 'of 40+ characters'],
                  ['Deleted', `${s!.deleted.toLocaleString()}`, 'characters'],
                ].map(([k, v, sub]) => (
                  <div key={k} className="rounded-2xl border border-white/[.08] bg-ink-950/60 p-3">
                    <dt className="text-[.68rem] text-white/45">{k}</dt>
                    <dd className="sx-mono mt-1 text-lg text-ivory">{v}</dd>
                    <dd className="text-[.68rem] text-white/40">{sub}</dd>
                  </div>
                ))}
              </dl>
              {s!.matchesSubmission === false && <p className="mt-3 text-[.75rem] text-signal-amber">The recording is incomplete: the replay ends with different code than was submitted (for example, edits made while offline were not sent).</p>}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="inline-flex h-9 items-center gap-2 rounded-full bg-volt px-4 text-[.8rem] text-ink-950">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{playing ? 'Pause' : 'Play'}</button>
                <button onClick={() => step(-1)} aria-label="Previous edit" className="rounded-full border border-white/15 p-2 text-white/70 hover:text-ivory"><ChevronLeft className="h-4 w-4" /></button>
                <button onClick={() => step(1)} aria-label="Next edit" className="rounded-full border border-white/15 p-2 text-white/70 hover:text-ivory"><ChevronRight className="h-4 w-4" /></button>
                <button onClick={() => jump(events.length - 1)} aria-label="Jump to the end" className="rounded-full border border-white/15 p-2 text-white/70 hover:text-ivory"><SkipForward className="h-4 w-4" /></button>
                <div className="ml-1 flex items-center gap-1" role="group" aria-label="Speed">
                  {SPEEDS.map((x) => <button key={x} aria-pressed={speed === x} onClick={() => setSpeed(x)} className={`rounded-full border px-2.5 py-1 text-[.72rem] ${speed === x ? 'border-volt/50 bg-volt/15 text-volt' : 'border-white/10 text-white/55'}`}>{x}×</button>)}
                </div>
                <span className="sx-mono ml-auto text-[.75rem] text-white/50">
                  Edit {index + 1} of {events.length} · {duration(current ? current[0] : 0)} in
                  {current && <> · <span className={current[4] === 'p' || current[4] === 'x' ? 'text-signal-amber' : 'text-white/70'}>{KIND[current[4]]}{current[3].length > 1 ? ` ${current[3].length} chars` : ''}</span></>}
                </span>
              </div>

              <div
                className="relative mt-3 h-6 cursor-pointer rounded-full bg-white/[.05]"
                role="slider" tabIndex={0} aria-label="Replay position" aria-valuemin={0} aria-valuemax={events.length} aria-valuenow={index + 1}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPlaying(false); seek(((e.clientX - r.left) / r.width) * total); }}
                onKeyDown={(e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }}
              >
                <div className="absolute inset-y-0 left-0 rounded-full bg-volt/25" style={{ width: `${progress}%` }} />
                {s!.pastes.map((p) => (
                  <span key={p.index} title={`Paste of ${p.chars} characters at ${duration(p.at)}`} className="absolute top-0.5 h-5 w-1 -translate-x-1/2 rounded-full bg-signal-amber" style={{ left: `${total ? (play[p.index] / total) * 100 : 0}%` }} />
                ))}
                <span className="absolute top-0 h-6 w-0.5 -translate-x-1/2 bg-ivory" style={{ left: `${progress}%` }} />
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_15rem]">
                <pre className="max-h-[55vh] min-h-[16rem] overflow-auto rounded-2xl border border-white/[.08] bg-ink-950 py-2 text-[.76rem] leading-[1.55]" aria-label="Code at this point">
                  <code>
                    {lines.map((l, i) => {
                      const hit = marked && i + 1 >= marked.first && i + 1 <= marked.last;
                      return (
                        <div key={i} className={`flex ${hit ? (marked!.paste ? 'bg-signal-amber/[.16]' : 'bg-volt/[.08]') : ''}`}>
                          <span className="sx-mono w-10 shrink-0 select-none pr-3 text-right text-white/25">{i + 1}</span>
                          <span className="whitespace-pre pr-4 text-white/80">{l || ' '}</span>
                        </div>
                      );
                    })}
                  </code>
                </pre>
                <div className="rounded-2xl border border-white/[.08] bg-ink-950/60 p-3">
                  <p className="flex items-center gap-1.5 text-[.75rem] text-white/60"><ClipboardPaste className="h-3.5 w-3.5 text-signal-amber" /> Large pastes</p>
                  {s!.pastes.length === 0 ? <p className="mt-2 text-[.75rem] text-white/40">None. Everything was typed or pasted in small pieces.</p> : (
                    <ul className="mt-2 space-y-1.5">
                      {s!.pastes.map((p) => (
                        <li key={p.index}>
                          <button onClick={() => jump(p.index)} className={`w-full rounded-xl border px-2.5 py-1.5 text-left text-[.74rem] ${index === p.index ? 'border-signal-amber/50 bg-signal-amber/10' : 'border-white/10 hover:border-white/25'}`}>
                            <span className="text-ivory">{p.chars} chars</span> <span className="text-white/45">· {p.lines} line{p.lines === 1 ? '' : 's'} at line {p.line} · {duration(p.at)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-[.68rem] leading-relaxed text-white/40">A paste can be the candidate's own code moved within the editor, or the starter template. Watch the replay before drawing a conclusion.</p>
                </div>
              </div>
            </>
          )}
      </div>
    </div>,
    document.body,
  );
}
