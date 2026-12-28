import { useCallback, useEffect, useState } from 'react';
import { Archive, ArrowLeft, CalendarPlus, Copy, Layers, Loader, Pencil, RotateCcw } from 'lucide-react';
import { templatesApi, type BankQuestion, type Template, type TemplatePreview } from '@/lib/templates';
import { toLocalInput } from '@/lib/scheduledExams';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

function QuestionEditor({ q, onSaved }: { q: BankQuestion; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState(q.prompt);
  const [answer, setAnswer] = useState(q.answer);
  const [points, setPoints] = useState(String(q.points));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) return <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-[.75rem] text-white/60 hover:text-ivory"><Pencil className="h-3 w-3" aria-hidden="true" /> Edit</button>;
  const save = async () => {
    setBusy(true); setError('');
    try { await templatesApi.editQuestion(q.key, { prompt, answer, points: Number(points) }); setOpen(false); onSaved(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const field = 'mt-1 block w-full rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-[.84rem] text-ivory outline-none focus:border-volt/50';
  return (
    <form className="mt-3 space-y-2 rounded-xl border border-white/10 p-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="text-[.75rem] text-white/60">Saved as version {q.version + 1}. Exams already scheduled keep their own copy.</p>
      <label className="block text-[.72rem] text-white/60">Question<textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} className={field} /></label>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <label className="block text-[.72rem] text-white/60">{q.type === 'mcq' ? 'Correct option (exact text)' : 'Answer / key points'}<input value={answer} onChange={(e) => setAnswer(e.target.value)} className={field} /></label>
        <label className="block text-[.72rem] text-white/60">Points<input type="number" min={0.5} step={0.5} value={points} onChange={(e) => setPoints(e.target.value)} className={field} /></label>
      </div>
      {error && <p role="alert" className="text-[.78rem] text-red-200">{error}</p>}
      <div className="flex gap-2"><button type="submit" disabled={busy} className="lx-btn-gold h-9 rounded-full px-4 text-[.78rem] disabled:opacity-40">{busy ? 'Saving…' : 'Save new version'}</button><button type="button" onClick={() => setOpen(false)} className="h-9 px-3 text-[.78rem] text-white/60 hover:text-ivory">Cancel</button></div>
    </form>
  );
}

function TemplateDetail({ id, onBack, onScheduled }: { id: string; onBack: () => void; onScheduled: (examId: string) => void }) {
  const [data, setData] = useState<{ template: Template; preview: TemplatePreview; questions: BankQuestion[] } | null>(null);
  const [title, setTitle] = useState('');
  const [startAt, setStartAt] = useState(() => toLocalInput(new Date(Date.now() + 2 * 86_400_000)));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => templatesApi.get(id).then((r) => { setData(r); setName(r.template.name); setTitle((t) => t || r.template.name); }).catch((e) => setError(errText(e))), [id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); setError(''); try { await fn(); await load(); } catch (e) { setError(errText(e)); } finally { setBusy(''); } };
  if (!data) return error ? <p role="alert" className="text-sm text-red-200">{error}</p> : <p className="flex items-center gap-2 text-white/55"><Loader className="h-4 w-4 animate-spin" /> Loading…</p>;
  const { template: t, preview: p, questions } = data;
  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.8rem] text-white/60 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All templates</button>
      {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-[.85rem] text-red-200">{error}</p>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act('rename', () => templatesApi.update(id, { name })); }}>
          <label className="text-[.72rem] text-white/60">Template name<input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block w-72 max-w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[1.05rem] text-ivory outline-none focus:border-volt/50" /></label>
          {name !== t.name && <button type="submit" disabled={!!busy} className="lx-btn-glass h-10 rounded-full px-4 text-[.78rem]">Rename</button>}
        </form>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void act('clone', () => templatesApi.clone(id))} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><Copy className="h-3.5 w-3.5" aria-hidden="true" /> Clone</button>
          {t.status === 'active'
            ? <button onClick={() => void act('archive', () => templatesApi.archive(id)).then(onBack)} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archive</button>
            : <button onClick={() => void act('restore', () => templatesApi.restore(id))} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore</button>}
        </div>
      </div>
      <p className="text-[.8rem] text-white/60">Version {t.version} · {p.durationMin} min · {p.questionCount} questions · {p.totalPoints} marks{p.minutesPerQuestion ? ` · about ${p.minutesPerQuestion} min per question` : ''}</p>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
          <h3 className="text-[1rem] text-ivory">Preview</h3>
          <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
            {Object.entries(p.byType).map(([k, n]) => <div key={k} className="rounded-xl border border-white/[.07] p-3"><dt className="text-[.7rem] uppercase tracking-[.12em] text-white/55">{k === 'mcq' ? 'Multiple choice' : k}</dt><dd className="sx-mono mt-1 text-xl text-ivory">{n}</dd></div>)}
          </dl>
          <table className="mt-4 w-full text-[.82rem]">
            <thead><tr className="text-left text-white/55"><th className="py-1 font-normal">Section</th><th className="py-1 text-right font-normal">Questions</th><th className="py-1 text-right font-normal">Marks</th></tr></thead>
            <tbody>{p.sections.map((s) => <tr key={s.section} className="border-t border-white/[.06] text-white/75"><td className="py-1.5">{s.section}</td><td className="py-1.5 text-right">{s.questions}</td><td className="py-1.5 text-right">{s.points}</td></tr>)}</tbody>
          </table>
          {p.warnings.length > 0 && <ul className="mt-3 space-y-1 text-[.8rem] text-signal-amber">{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
        <form className="space-y-3 rounded-2xl border border-volt/25 bg-volt/[.03] p-5" onSubmit={(e) => { e.preventDefault(); void act('schedule', async () => { const r = await templatesApi.schedule(id, { title, startAt: new Date(startAt).toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }); onScheduled(r.examId); }); }}>
          <h3 className="flex items-center gap-2 text-[1rem] text-ivory"><CalendarPlus className="h-4 w-4 text-volt" aria-hidden="true" /> Use this template</h3>
          <p className="text-[.78rem] text-white/60">Creates a draft exam with a copy of these questions. Review it, choose candidates and publish as usual.</p>
          <label className="block text-[.72rem] text-white/60">Exam title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.86rem] text-ivory outline-none focus:border-volt/50" /></label>
          <label className="block text-[.72rem] text-white/60">Starts<input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} className="mt-1 block w-full rounded-xl border border-white/10 bg-ink-950 px-3 py-2 text-[.86rem] text-ivory outline-none focus:border-volt/50" /></label>
          <button type="submit" disabled={!!busy || t.status !== 'active' || !questions.length} className="lx-btn-gold inline-flex h-10 w-full items-center justify-center gap-2 rounded-full text-[.82rem] disabled:opacity-40">{busy === 'schedule' && <Loader className="h-4 w-4 animate-spin" />} Create draft exam</button>
        </form>
      </section>

      <ol className="space-y-2">
        {questions.map((q, i) => (
          <li key={q.key} className="rounded-xl border border-white/[.07] bg-ink-900/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[.88rem] text-ivory"><span className="sx-mono mr-2 text-white/55">{i + 1}.</span>{q.prompt}</p>
              <span className="shrink-0 text-[.72rem] text-white/55">{q.points} mk · v{q.version}</span>
            </div>
            {q.type === 'mcq' && <p className="mt-1 text-[.78rem] text-white/60">{q.options.join(' · ')} · key: <span className="text-volt">{q.answer || 'missing'}</span></p>}
            <QuestionEditor q={q} onSaved={() => void load()} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Reusable assessment templates of the recruiter's institution. */
export default function TemplatesView({ onBack, onOpenExam }: { onBack: () => void; onOpenExam: (examId: string) => void }) {
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [list, setList] = useState<Template[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { templatesApi.list(status).then((r) => setList(r.templates)).catch((e) => setError(errText(e))); }, [status, open]);
  if (open) return <TemplateDetail id={open} onBack={() => setOpen(null)} onScheduled={onOpenExam} />;
  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.8rem] text-white/60 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> Scheduled exams</button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-2xl text-ivory"><Layers className="h-5 w-5 text-volt" aria-hidden="true" /> Templates</h2><p className="mt-1 text-[.85rem] text-white/60">Reuse an exam's questions, timing and scoring. Make one from any exam with <span className="text-ivory">Save as template</span>.</p></div>
        <div className="flex gap-2">{(['active', 'archived'] as const).map((s) => <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className={`rounded-full border px-4 py-1.5 text-[.78rem] ${status === s ? 'border-volt/50 bg-volt/10 text-volt' : 'border-white/10 text-white/60 hover:text-ivory'}`}>{s === 'active' ? 'Active' : 'Archived'}</button>)}</div>
      </div>
      {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
      {!list ? <p className="flex items-center gap-2 text-white/55"><Loader className="h-4 w-4 animate-spin" /> Loading…</p> : list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-[.9rem] text-white/60">{status === 'active' ? 'No templates yet. Open an exam and choose Save as template.' : 'Nothing archived.'}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((t) => (
            <li key={t.id}><button onClick={() => setOpen(t.id)} className="w-full rounded-2xl border border-white/[.08] bg-ink-900/70 p-5 text-left hover:border-white/20">
              <span className="block text-[1rem] text-ivory">{t.name}</span>
              <span className="mt-1 block text-[.78rem] text-white/60">{t.questionCount} questions · {t.durationMin} min · version {t.version}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
