import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Accessibility, AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BellRing, CalendarClock, Check, CheckCircle2, ChevronRight, Clock, Copy, Download,
  FileText, FileUp, ListChecks, UserCheck, Loader, Mail, Pencil, Plus, Radio, RefreshCw, Search, Send, Shuffle, Sparkles, Trash2, Upload, Users, Wand2, X, XCircle,
} from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { templatesApi } from '@/lib/templates';
import { Layers } from 'lucide-react';
import TemplatesView from './TemplatesView';
import GettingStarted from './GettingStarted';
import { pdfToText } from '@/lib/pdfText';
import AccommodationDialog from './AccommodationDialog';
import {
  EXAM_TYPES, countdown, examsApi, fileToBase64, toLocalInput,
  type ExamDetail, type ExamInput, type MailStatus, type PaperQuestion, type PaperQuestionType, type ParsedPaper, type RosterRow, type ScheduledExam, type Accommodation,
} from '@/lib/scheduledExams';

export interface CandidateLite {
  id: string;
  name: string;
  email: string;
  department: string;
  enrollmentNo: string;
}

type ReportViewType = ComponentType<{ report: any }>;

interface Props {
  candidates: CandidateLite[];
  ReportView: ReportViewType;
}

// ------------------------------------------------------------------ small pieces

const PHASE: Record<string, { label: string; cls: string; dot?: string }> = {
  draft: { label: 'Draft', cls: 'border-white/15 bg-white/[.04] text-white/60' },
  upcoming: { label: 'Scheduled', cls: 'border-signal-blue/40 bg-signal-blue/10 text-signal-blue', dot: 'bg-signal-blue' },
  live: { label: 'Live now', cls: 'border-volt/40 bg-volt/10 text-volt', dot: 'bg-volt animate-pulse-ring' },
  ended: { label: 'Ended', cls: 'border-white/15 bg-white/[.04] text-white/50' },
  cancelled: { label: 'Cancelled', cls: 'border-signal-red/40 bg-signal-red/10 text-signal-red' },
};

const ROSTER_STATUS: Record<string, { label: string; cls: string }> = {
  not_started: { label: 'Not started', cls: 'text-white/40' },
  face_gate_pending: { label: 'Face check', cls: 'text-white/60' },
  pending_manual_review: { label: 'Needs your approval', cls: 'text-signal-red' },
  in_progress: { label: 'Writing', cls: 'text-signal-blue' },
  abandoned: { label: 'Left · can rejoin', cls: 'text-signal-amber' },
  submitted: { label: 'Submitted', cls: 'text-volt' },
  auto_submitted: { label: 'Auto-submitted', cls: 'text-signal-amber' },
};

const MAIL_KIND: Record<string, string> = { scheduled: 'Schedule notice', rescheduled: 'Reschedule notice', reminder: 'Reminder', cancelled: 'Cancellation', test: 'Test' };
const MAIL_STATUS: Record<string, string> = {
  sent: 'text-volt', queued: 'text-signal-blue', sending: 'text-signal-blue', retry: 'text-signal-amber', failed: 'text-signal-red', not_configured: 'text-white/40',
};

const TYPE_LABEL: Record<PaperQuestionType, string> = { mcq: 'Multiple choice', short: 'Short answer', descriptive: 'Written answer' };

const tone = (pct: number | null | undefined) =>
  pct == null ? 'text-white/30' : pct >= 70 ? 'text-volt' : pct >= 40 ? 'text-signal-amber' : 'text-signal-red';

const fmtDate = (v: string | Date) => new Date(v).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = (v: string | Date) => new Date(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtFull = (v: string | Date | null) => (v ? `${fmtDate(v)}, ${fmtTime(v)}` : '—');
const browserTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function Badge({ phase }: { phase: string }) {
  const p = PHASE[phase] ?? PHASE.draft;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[.68rem] font-medium ${p.cls}`}>
      {p.dot && <span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />}
      {p.label}
    </span>
  );
}

/** group: render a <div role="group"> instead of a <label>, for fields holding buttons (a label would forward its clicks to them). */
function Field({ label, hint, children, className = '', group = false }: { label: string; hint?: ReactNode; children: ReactNode; className?: string; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className={`block ${className}`} {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="sx-eyebrow text-[.6rem] text-white/45">{label}</span>
      <div className="mt-2">{children}</div>
      {hint && <span className="mt-1.5 block text-[.72rem] text-white/35">{hint}</span>}
    </Tag>
  );
}

const inputCls = 'w-full rounded-xl border border-white/10 bg-ink-950/70 px-3.5 py-2.5 text-[.88rem] text-ivory placeholder:text-white/25 outline-none transition focus:border-volt/50 focus:ring-2 focus:ring-volt/15';

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-xl border border-white/[.08] bg-ink-950/40 p-3.5 text-left transition hover:border-white/15" aria-pressed={checked}>
      <span className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${checked ? 'bg-volt' : 'bg-white/15'}`}>
        <span className={`h-4 w-4 rounded-full bg-ink-950 transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </span>
      <span>
        <span className="block text-[.85rem] text-ivory">{label}</span>
        {hint && <span className="mt-0.5 block text-[.74rem] text-white/40">{hint}</span>}
      </span>
    </button>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: NoInfer<T>) => void; options: ReadonlyArray<readonly [T, string]> }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-full border border-white/10 bg-ink-950/60 p-1">
      {options.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`rounded-full px-3.5 py-1.5 text-[.78rem] transition ${value === k ? 'bg-volt text-ink-950' : 'text-white/60 hover:text-ivory'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Searchable multi-select of registered candidates. */
function CandidatePicker({ candidates, selected, onChange }: { candidates: CandidateLite[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState('');
  const sel = useMemo(() => new Set(selected), [selected]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return candidates.filter((c) => !s || [c.name, c.email, c.department, c.enrollmentNo].some((v) => (v ?? '').toLowerCase().includes(s)));
  }, [candidates, q]);
  const allShown = list.length > 0 && list.every((c) => sel.has(c.id));
  return (
    <div className="rounded-xl border border-white/10 bg-ink-950/50">
      <div className="flex items-center gap-2 border-b border-white/[.06] p-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, department, enrollment" className="w-full rounded-lg bg-transparent py-1.5 pl-8 pr-2 text-[.82rem] text-ivory outline-none placeholder:text-white/25" />
        </div>
        <button
          type="button"
          onClick={() => {
            const next = new Set(sel);
            for (const c of list) {
              if (allShown) next.delete(c.id);
              else next.add(c.id);
            }
            onChange([...next]);
          }}
          className="rounded-full border border-white/10 px-3 py-1 text-[.72rem] text-white/70 hover:text-ivory"
        >
          {allShown ? 'Clear shown' : `Select shown (${list.length})`}
        </button>
      </div>
      <ul className="max-h-64 overflow-y-auto p-1.5">
        {list.length === 0 && <li className="p-4 text-center text-[.8rem] text-white/35">No registered candidates match.</li>}
        {list.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onChange(sel.has(c.id) ? selected.filter((x) => x !== c.id) : [...selected, c.id])} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/[.04]">
              <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${sel.has(c.id) ? 'border-volt bg-volt text-ink-950' : 'border-white/25'}`}>{sel.has(c.id) && <Check className="h-3 w-3" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[.82rem] text-ivory">{c.name || c.email}</span>
                <span className="block truncate text-[.7rem] text-white/35">{c.email}{c.department ? ` · ${c.department}` : ''}{c.enrollmentNo ? ` · ${c.enrollmentNo}` : ''}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-white/[.06] px-3 py-2 text-[.72rem] text-white/40">{selected.length} selected of {candidates.length} registered</p>
    </div>
  );
}

// ------------------------------------------------------------------ question editor

function QuestionCard({ q, index, total, locked, onChange, onRemove, onMove }: {
  q: PaperQuestion; index: number; total: number; locked: boolean;
  onChange: (q: PaperQuestion) => void; onRemove: () => void; onMove: (dir: -1 | 1) => void;
}) {
  const set = (patch: Partial<PaperQuestion>) => onChange({ ...q, ...patch, answerSource: patch.answer !== undefined ? 'admin' : patch.answerSource ?? q.answerSource });
  const needsReview = q.answerSource === 'ai' || (q.type === 'mcq' && !q.answer) || (q.type !== 'mcq' && !q.answer.trim());
  return (
    <div className={`rounded-2xl border p-4 transition ${needsReview ? 'border-signal-amber/30 bg-signal-amber/[.03]' : 'border-white/[.08] bg-ink-900/60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="sx-mono grid h-7 min-w-7 place-items-center rounded-lg bg-white/[.06] px-1.5 text-[.72rem] text-white/70">{index + 1}</span>
        <select disabled={locked} value={q.type} onChange={(e) => {
          const type = e.target.value as PaperQuestionType;
          onChange({ ...q, type, options: type === 'mcq' ? (q.options.length >= 2 ? q.options : ['', '', '', '']) : [], answer: type === 'mcq' ? '' : q.answer, answerSource: 'admin' });
        }} className="rounded-lg border border-white/10 bg-ink-950 px-2 py-1 text-[.75rem] text-white/80 outline-none">
          {(Object.keys(TYPE_LABEL) as PaperQuestionType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[.75rem] text-white/50">
          <input disabled={locked} type="number" min={0.5} max={100} step={0.5} value={q.points} onChange={(e) => onChange({ ...q, points: Math.max(0.5, Number(e.target.value) || 1) })} className="w-16 rounded-lg border border-white/10 bg-ink-950 px-2 py-1 text-[.78rem] text-ivory outline-none" />
          marks
        </label>
        {q.section && <span className="rounded-full border border-white/10 px-2 py-0.5 text-[.68rem] text-white/45">{q.section}</span>}
        {q.answerSource === 'ai' && (
          <button type="button" disabled={locked} onClick={() => onChange({ ...q, answerSource: 'admin' })} className="inline-flex items-center gap-1 rounded-full border border-signal-amber/40 bg-signal-amber/10 px-2.5 py-0.5 text-[.68rem] text-signal-amber hover:bg-signal-amber/20" title="The paper had no answer; the AI worked it out. Click once you have checked it.">
            <Sparkles className="h-3 w-3" /> AI answer · mark verified
          </button>
        )}
        {!locked && (
          <div className="ml-auto flex items-center gap-1">
            <button type="button" onClick={() => onMove(-1)} disabled={index === 0} className="grid h-7 w-7 place-items-center rounded-lg text-white/40 hover:bg-white/[.06] hover:text-ivory disabled:opacity-25" aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} className="grid h-7 w-7 place-items-center rounded-lg text-white/40 hover:bg-white/[.06] hover:text-ivory disabled:opacity-25" aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={onRemove} className="grid h-7 w-7 place-items-center rounded-lg text-white/40 hover:bg-signal-red/10 hover:text-signal-red" aria-label="Delete question"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>

      <textarea disabled={locked} value={q.prompt} onChange={(e) => onChange({ ...q, prompt: e.target.value })} rows={Math.min(8, Math.max(2, Math.ceil(q.prompt.length / 90)))} className={`${inputCls} mt-3 resize-y`} placeholder="Question text" />

      {q.type === 'mcq' ? (
        <div className="mt-3 space-y-2">
          {q.options.map((opt, i) => {
            const correct = !!q.answer && q.answer === opt;
            return (
              <div key={i} className="flex items-center gap-2">
                <button type="button" disabled={locked || !opt.trim()} onClick={() => set({ answer: opt })} className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[.65rem] font-semibold transition ${correct ? 'border-volt bg-volt text-ink-950' : 'border-white/20 text-white/45 hover:border-volt/60'}`} aria-label={`Mark option ${String.fromCharCode(65 + i)} correct`}>
                  {correct ? <Check className="h-3.5 w-3.5" /> : String.fromCharCode(65 + i)}
                </button>
                <input disabled={locked} value={opt} onChange={(e) => {
                  const options = q.options.map((o, k) => (k === i ? e.target.value : o));
                  onChange({ ...q, options, answer: correct ? e.target.value : q.answer });
                }} className={`${inputCls} py-2`} placeholder={`Option ${String.fromCharCode(65 + i)}`} />
                {!locked && q.options.length > 2 && (
                  <button type="button" onClick={() => onChange({ ...q, options: q.options.filter((_, k) => k !== i), answer: correct ? '' : q.answer })} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/30 hover:text-signal-red" aria-label="Remove option"><X className="h-3.5 w-3.5" /></button>
                )}
              </div>
            );
          })}
          <div className="flex items-center justify-between">
            {!locked && q.options.length < 8 ? <button type="button" onClick={() => onChange({ ...q, options: [...q.options, ''] })} className="inline-flex items-center gap-1 text-[.75rem] text-white/50 hover:text-volt"><Plus className="h-3.5 w-3.5" /> Add option</button> : <span />}
            {!q.answer && <span className="inline-flex items-center gap-1 text-[.72rem] text-signal-amber"><AlertTriangle className="h-3.5 w-3.5" /> Click the letter of the correct option</span>}
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <textarea disabled={locked} value={q.answer} onChange={(e) => set({ answer: e.target.value })} rows={q.type === 'short' ? 1 : 3} className={`${inputCls} resize-y`} placeholder={q.type === 'short' ? 'Expected answer (the AI accepts equivalent answers)' : 'Key points of a full-mark answer (the AI marks against these)'} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ builder

type Step = 0 | 1 | 2 | 3;
const STEPS = ['Question paper', 'Review questions', 'Schedule', 'Candidates & mail'];

interface BuilderProps {
  candidates: CandidateLite[];
  existing?: ExamDetail | null;
  onDone: (examId: string | null, message?: string) => void;
  onCancel: () => void;
}

function defaultStart() {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setMinutes(0, 0, 0);
  d.setHours(10);
  return d;
}

function ExamBuilder({ candidates, existing, onDone, onCancel }: BuilderProps) {
  const editing = !!existing;
  const locked = !!existing?.locked;
  const [step, setStep] = useState<Step>(editing ? 1 : 0);
  // paper
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState('');
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState('');
  const [parsed, setParsed] = useState<ParsedPaper | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // exam
  const ex = existing?.exam;
  const [questions, setQuestions] = useState<PaperQuestion[]>(existing?.questions ?? []);
  const [title, setTitle] = useState(ex?.title ?? '');
  const [examType, setExamType] = useState(ex?.examType ?? 'general');
  const [startLocal, setStartLocal] = useState(toLocalInput(ex ? new Date(ex.startAt) : defaultStart()));
  // "Start now": the exam opens for candidates the moment it is published
  const [startNow, setStartNow] = useState(false);
  const [durationMin, setDurationMin] = useState(ex?.durationMin ?? 60);
  const [notes, setNotes] = useState(ex?.notes ?? '');
  const [shuffle, setShuffle] = useState(ex?.shuffle ?? false);
  const [lateEntryMin, setLateEntryMin] = useState(ex?.lateEntryMin ?? 0);
  const [audienceMode, setAudienceMode] = useState<'all' | 'selected'>(ex?.audience.mode ?? 'all');
  const [audienceIds, setAudienceIds] = useState<string[]>(ex?.audience.userIds ?? []);
  const [announce, setAnnounce] = useState(ex?.announce ?? true);
  const [remind, setRemind] = useState(ex?.reminder.enabled ?? true);
  const [remindBefore, setRemindBefore] = useState(ex?.reminder.minutesBefore ?? 30);
  const [remindTo, setRemindTo] = useState<'assigned' | 'all' | 'custom'>(ex?.reminder.recipients ?? 'assigned');
  const [remindIds, setRemindIds] = useState<string[]>(ex?.reminder.userIds ?? []);
  const [remindExtra, setRemindExtra] = useState((ex?.reminder.extraEmails ?? []).join(', '));
  const [mail, setMail] = useState<MailStatus | null>(null);
  const [saving, setSaving] = useState<'draft' | 'publish' | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    examsApi.mailStatus().then(setMail).catch(() => {});
  }, []);

  const startDate = useMemo(() => (startNow ? new Date() : new Date(startLocal)), [startLocal, startNow]);
  const endDate = useMemo(() => new Date(startDate.getTime() + durationMin * 60_000), [startDate, durationMin]);
  const totalMarks = useMemo(() => Math.round(questions.reduce((s, q) => s + (Number(q.points) || 0), 0) * 10) / 10, [questions]);
  const review = useMemo(() => questions.filter((q) => q.answerSource === 'ai' || !q.answer.trim()).length, [questions]);
  const mcqMissing = useMemo(() => questions.filter((q) => q.type === 'mcq' && !q.answer).length, [questions]);
  const counts = useMemo(() => ({ mcq: questions.filter((q) => q.type === 'mcq').length, short: questions.filter((q) => q.type === 'short').length, descriptive: questions.filter((q) => q.type === 'descriptive').length }), [questions]);
  const assignedCount = audienceMode === 'all' ? candidates.length : audienceIds.length;

  const runParse = async () => {
    setError('');
    setParsing(true);
    const stages = ['Reading the document', 'Finding the questions', 'Matching options and answers', 'Working out missing answers', 'Checking marks'];
    let i = 0;
    setParseStage(stages[0]);
    const t = window.setInterval(() => setParseStage(stages[Math.min(stages.length - 1, ++i)]), 3500);
    try {
      // A PDF is also read in the browser; the server uses that text if its own PDF reader fails.
      let clientText = '';
      if (mode === 'file' && file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
        clientText = await pdfToText(await file.arrayBuffer()).catch(() => '');
      }
      const body = mode === 'file' && file
        ? { fileName: file.name, contentType: file.type, fileBase64: await fileToBase64(file), examType, ...(clientText ? { clientText } : {}) }
        : { text: pasted, examType };
      const res = await examsApi.parse(body);
      if (!res.questions.length) throw new Error('No questions were found in this paper. Check that it has numbered questions, or paste the text instead.');
      setParsed(res);
      setQuestions(res.questions);
      if (res.title && !title) setTitle(res.title);
      if (res.durationMin) setDurationMin(res.durationMin);
      setStep(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The paper could not be read.');
    } finally {
      window.clearInterval(t);
      setParsing(false);
    }
  };

  const onFile = (f: File | undefined | null) => {
    if (!f) return;
    if (f.size > 9 * 1024 * 1024) return setError('The file is larger than 9 MB.');
    if (!/\.(pdf|docx|txt|md)$/i.test(f.name)) return setError('Upload a PDF, DOCX or TXT file.');
    setError('');
    setFile(f);
  };

  const canNext = step === 0 ? (mode === 'file' ? !!file : pasted.trim().length >= 20) : step === 1 ? questions.length > 0 && questions.every((q) => q.prompt.trim()) : step === 2 ? title.trim().length >= 3 && !Number.isNaN(startDate.getTime()) && durationMin >= 5 : true;

  const payload = (publish: boolean): ExamInput => ({
    title: title.trim(),
    examType,
    startAt: (startNow ? new Date() : startDate).toISOString(),
    durationMin,
    timezone: browserTz(),
    notes,
    shuffle,
    lateEntryMin,
    audience: { mode: audienceMode, userIds: audienceMode === 'selected' ? audienceIds : [] },
    reminder: { enabled: remind, minutesBefore: remindBefore, recipients: remindTo, userIds: remindTo === 'custom' ? remindIds : [], extraEmails: remindTo === 'custom' ? remindExtra.split(/[\s,;]+/).filter(Boolean) : [] },
    announce,
    ...(locked ? {} : { questions: questions.map((q) => ({ ...q, options: q.type === 'mcq' ? q.options.map((o) => o.trim()).filter(Boolean) : [] })) }),
    source: parsed ? { fileName: parsed.source.fileName, chars: parsed.source.chars, engine: parsed.engine } : null,
    publish,
  });

  const mailNote = (m?: { queued: number; sent: number; failed: number } | null) => {
    if (!announce) return '';
    if (mail && !mail.configured) return ' Email is not set up on the server, so no schedule emails were sent.';
    return m ? ` ${m.sent} schedule email${m.sent === 1 ? '' : 's'} sent${m.queued > m.sent ? `, ${m.queued - m.sent} more on the way` : ''}${m.failed ? `, ${m.failed} failed` : ''}.` : '';
  };

  const save = async (publish: boolean) => {
    setError('');
    if (publish && !startNow && startDate.getTime() < Date.now()) return setError('The start time has already passed. Pick a later time, or choose Start now.');
    if (publish && mcqMissing) return setError(`${mcqMissing} multiple-choice question${mcqMissing === 1 ? ' has' : 's have'} no correct option. Fix them in step 2.`);
    if (audienceMode === 'selected' && !audienceIds.length) return setError('Choose at least one candidate, or assign the exam to everyone.');
    setSaving(publish ? 'publish' : 'draft');
    try {
      if (editing && ex) {
        const body = payload(false);
        delete body.publish;
        delete body.source;
        await examsApi.update(ex.id, body);
        if (publish && ex.status === 'draft') {
          const r = await examsApi.publish(ex.id);
          onDone(ex.id, `Published. Candidates can see it in their portal now.${mailNote(r.mail)}`);
        } else onDone(ex.id, 'Changes saved.');
      } else {
        const r = await examsApi.create(payload(publish));
        if (publish && !r.published) {
          setError(`Saved as a draft, but not published: ${(r.problems ?? []).join(' ')}`);
          onDone(r.exam.id);
          return;
        }
        onDone(r.exam.id, publish ? `Published to ${assignedCount} candidate${assignedCount === 1 ? '' : 's'}: it is in their portal now.${mailNote(r.mail)}` : 'Saved as a draft. Candidates will not see it until you publish.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the exam.');
    } finally {
      setSaving(null);
    }
  };

  const updateQ = (i: number, q: PaperQuestion) => setQuestions((list) => list.map((x, k) => (k === i ? q : x)));
  const moveQ = (i: number, dir: -1 | 1) => setQuestions((list) => {
    const next = [...list];
    const j = i + dir;
    if (j < 0 || j >= next.length) return list;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-5">
        {/* stepper */}
        <div className="flex items-center justify-between gap-3">
          <button onClick={onCancel} className="inline-flex items-center gap-1.5 text-[.8rem] text-white/50 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All exams</button>
          <p className="sx-mono text-[.7rem] text-white/35">{editing ? 'Editing exam' : 'New exam'}</p>
        </div>
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((label, i) => {
            const done = i < step;
            const active = i === step;
            const reachable = editing ? i >= 1 : i <= step || (i === step + 1 && canNext);
            return (
              <li key={label}>
                <button type="button" disabled={!reachable || (i === 0 && editing)} onClick={() => setStep(i as Step)} className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${active ? 'border-volt/40 bg-volt/[.06]' : 'border-white/[.07] bg-ink-900/60 hover:border-white/15'} disabled:cursor-not-allowed disabled:opacity-50`}>
                  <span className={`sx-mono text-[.62rem] ${active || done ? 'text-volt' : 'text-white/35'}`}>{done ? '✓' : `0${i + 1}`}</span>
                  <span className={`mt-0.5 block truncate text-[.78rem] ${active ? 'text-ivory' : 'text-white/55'}`}>{label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-signal-red/30 bg-signal-red/10 p-3.5 text-[.85rem] text-red-200"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X className="h-4 w-4" /></button></div>}

        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
            {step === 0 && (
              <section className="space-y-5 rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
                <div>
                  <h2 className="text-xl text-ivory">Upload the question paper</h2>
                  <p className="mt-1 text-[.85rem] text-white/45">The AI reads the paper, separates the questions, options, marks and answer key, and works out any missing answers for you to check.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Segmented value={mode} onChange={setMode} options={[['file', 'Upload file'], ['text', 'Paste text']]} />
                  <select value={examType} onChange={(e) => setExamType(e.target.value)} className="rounded-full border border-white/10 bg-ink-950 px-3.5 py-2 text-[.78rem] text-white/80 outline-none">
                    {EXAM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label} exam</option>)}
                  </select>
                </div>
                {mode === 'file' ? (
                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => { e.preventDefault(); setDragOver(false); onFile(e.dataTransfer.files?.[0]); }}
                    onClick={() => fileRef.current?.click()}
                    className={`grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition ${dragOver ? 'border-volt bg-volt/[.05]' : file ? 'border-volt/40 bg-volt/[.03]' : 'border-white/12 hover:border-white/25'}`}
                  >
                    <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
                    {file ? (
                      <>
                        <FileText className="h-10 w-10 text-volt" />
                        <p className="mt-3 text-ivory">{file.name}</p>
                        <p className="sx-mono mt-1 text-[.72rem] text-white/40">{(file.size / 1024).toFixed(0)} KB · click to choose another</p>
                      </>
                    ) : (
                      <>
                        <FileUp className="h-10 w-10 text-white/35" />
                        <p className="mt-3 text-ivory">Drop the paper here, or click to browse</p>
                        <p className="mt-1 text-[.78rem] text-white/40">PDF, DOCX or TXT · up to 9 MB · text-based PDFs (scans need OCR first)</p>
                      </>
                    )}
                  </div>
                ) : (
                  <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={14} className={`${inputCls} font-mono text-[.8rem]`} placeholder={'1. What is 15% of 200?\n   a) 20   b) 25   c) 30   d) 35\n   Answer: c\n\n2. Explain normalisation in DBMS. [5 marks]'} />
                )}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[.75rem] text-white/35">Nothing is saved until you save or publish the exam.</p>
                  <button onClick={() => void runParse()} disabled={!canNext || parsing} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem] disabled:opacity-40">
                    {parsing ? <><Loader className="h-4 w-4 animate-spin" /> {parseStage}…</> : <><Wand2 className="h-4 w-4" /> Parse with AI</>}
                  </button>
                </div>
                {!editing && (
                  <button type="button" onClick={() => { setQuestions([{ type: 'mcq', prompt: '', options: ['', '', '', ''], answer: '', answerSource: 'admin', points: 1, section: null, explanation: null }]); setStep(1); }} className="text-[.78rem] text-white/45 underline-offset-4 hover:text-ivory hover:underline">
                    or write the questions by hand
                  </button>
                )}
              </section>
            )}

            {step === 1 && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
                  <div>
                    <h2 className="text-xl text-ivory">Review the questions</h2>
                    <p className="mt-1 text-[.82rem] text-white/45">
                      {locked ? 'Candidates have started this exam, so its questions are read-only.' : 'Edit anything the AI got wrong. Click an option letter to mark the correct answer.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[.72rem]">
                    {parsed && <span className="rounded-full border border-white/10 px-2.5 py-1 text-white/50">{parsed.engine === 'ai' ? 'Parsed by AI' : 'Parsed by rules'} · {parsed.source.fileName}</span>}
                    <span className="rounded-full border border-white/10 px-2.5 py-1 text-white/60">{questions.length} questions · {totalMarks} marks</span>
                    {review > 0 && <span className="rounded-full border border-signal-amber/40 bg-signal-amber/10 px-2.5 py-1 text-signal-amber">{review} to check</span>}
                  </div>
                </div>
                {parsed?.warnings.map((w) => <p key={w} className="flex items-start gap-2 rounded-xl border border-signal-amber/25 bg-signal-amber/[.06] p-3 text-[.8rem] text-signal-amber"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{w}</p>)}
                <div className="space-y-3">
                  {questions.map((q, i) => (
                    <QuestionCard key={q.key ?? q.id ?? i} q={q} index={i} total={questions.length} locked={locked} onChange={(nq) => updateQ(i, nq)} onRemove={() => setQuestions((l) => l.filter((_, k) => k !== i))} onMove={(d) => moveQ(i, d)} />
                  ))}
                </div>
                {!locked && (
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(TYPE_LABEL) as PaperQuestionType[]).map((t) => (
                      <button key={t} type="button" onClick={() => setQuestions((l) => [...l, { key: `n${Date.now()}`, type: t, prompt: '', options: t === 'mcq' ? ['', '', '', ''] : [], answer: '', answerSource: 'admin', points: t === 'mcq' ? 1 : t === 'short' ? 2 : 5, section: null, explanation: null }])} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-white/15 px-4 py-2 text-[.78rem] text-white/60 hover:border-volt/40 hover:text-volt">
                        <Plus className="h-3.5 w-3.5" /> {TYPE_LABEL[t]}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {step === 2 && (
              <section className="space-y-5 rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
                <div>
                  <h2 className="text-xl text-ivory">Schedule</h2>
                  <p className="mt-1 text-[.85rem] text-white/45">The exam opens to candidates at the start time and closes for everyone at the end, submitting whatever they have written.</p>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Exam title" className="sm:col-span-2"><input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. Placement Aptitude Test — Batch 2027" maxLength={140} /></Field>
                  <Field label="Type of exam">
                    <select value={examType} onChange={(e) => setExamType(e.target.value)} className={inputCls}>
                      {EXAM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Starts" group hint={startNow ? 'Candidates can begin as soon as you publish.' : `Your time zone: ${browserTz()}`}>
                    <div className="space-y-2">
                      {!(editing && ex?.status !== 'draft') && (
                        <div className="inline-flex rounded-full border border-white/10 p-0.5 text-[.75rem]" role="radiogroup" aria-label="When the exam starts">
                          {([[true, 'Start now'], [false, 'Pick a time']] as const).map(([v, l]) => (
                            <button key={l} type="button" role="radio" aria-checked={startNow === v} onClick={() => setStartNow(v)} className={`rounded-full px-3.5 py-1.5 transition ${startNow === v ? 'bg-volt text-ink-950' : 'text-white/60 hover:text-ivory'}`}>{l}</button>
                          ))}
                        </div>
                      )}
                      {startNow
                        ? <p className="rounded-xl border border-volt/25 bg-volt/[.05] px-3.5 py-2.5 text-[.85rem] text-ivory">Opens the moment you publish</p>
                        : <input type="datetime-local" aria-label="Start date and time" value={startLocal} onChange={(e) => setStartLocal(e.target.value)} className={`${inputCls} [color-scheme:dark]`} />}
                    </div>
                  </Field>
                  <Field label="Duration" group className="sm:col-span-2" hint={!Number.isNaN(endDate.getTime()) ? `Ends ${fmtFull(endDate)}` : undefined}>
                    <div className="flex flex-wrap items-center gap-2">
                      {[15, 30, 45, 60, 90, 120, 180].map((m) => (
                        <button key={m} type="button" onClick={() => setDurationMin(m)} className={`rounded-full border px-3.5 py-1.5 text-[.78rem] transition ${durationMin === m ? 'border-volt bg-volt text-ink-950' : 'border-white/10 text-white/60 hover:text-ivory'}`}>{m < 60 ? `${m} min` : `${m / 60} h`}</button>
                      ))}
                      <label className="flex items-center gap-2 text-[.78rem] text-white/50">
                        <input type="number" aria-label="Duration in minutes" min={5} max={600} value={durationMin} onChange={(e) => setDurationMin(Math.max(5, Math.min(600, Number(e.target.value) || 5)))} className="w-20 rounded-full border border-white/10 bg-ink-950 px-3 py-1.5 text-ivory outline-none" /> minutes
                      </label>
                    </div>
                  </Field>
                  <Field label="Late entry" hint="Candidates who have not started by then cannot join.">
                    <select value={lateEntryMin} onChange={(e) => setLateEntryMin(Number(e.target.value))} className={inputCls}>
                      <option value={0}>Allowed until the exam ends</option>
                      {[5, 10, 15, 30, 45, 60].filter((m) => m < durationMin).map((m) => <option key={m} value={m}>Closes {m} min after the start</option>)}
                    </select>
                  </Field>
                  <div className="space-y-2 pt-6">
                    <Toggle checked={shuffle} onChange={setShuffle} label="Shuffle question order" hint="Each candidate gets the questions in a different order." />
                  </div>
                  <Field label="Instructions for candidates (optional)" className="sm:col-span-2" hint="Shown in the portal and included in the emails.">
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={1000} className={inputCls} placeholder="e.g. Calculators are not allowed. Written answers are marked by the AI against the model answer." />
                  </Field>
                </div>
              </section>
            )}

            {step === 3 && (
              <section className="space-y-5">
                <div className="space-y-4 rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
                  <div className="flex items-center gap-2"><Users className="h-4 w-4 text-volt" /><h2 className="text-xl text-ivory">Who takes the exam</h2></div>
                  <p className="text-[.82rem] text-white/45">The exam appears only in the portal of these registered candidates.</p>
                  <Segmented value={audienceMode} onChange={setAudienceMode} options={[['all', `All registered (${candidates.length})`], ['selected', 'Selected candidates']]} />
                  {audienceMode === 'selected' && <CandidatePicker candidates={candidates} selected={audienceIds} onChange={setAudienceIds} />}
                  {audienceMode === 'all' && <p className="text-[.75rem] text-white/35">Candidates who register after you publish will see it too.</p>}
                </div>

                <div className="space-y-4 rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
                  <div className="flex items-center gap-2"><Mail className="h-4 w-4 text-volt" /><h2 className="text-xl text-ivory">Mail agent</h2></div>
                  {mail && !mail.configured && (
                    <p className="flex items-start gap-2 rounded-xl border border-signal-amber/25 bg-signal-amber/[.06] p-3 text-[.8rem] text-signal-amber">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      Email delivery is not configured on the server yet. The emails will be logged, not sent. See the Mail agent tab for setup.
                    </p>
                  )}
                  <Toggle checked={announce} onChange={setAnnounce} label="Email the schedule when the exam is published" hint="Date, start time, duration and a calendar invite go to every assigned candidate. They are emailed again if you change the time." />
                  <Toggle checked={remind} onChange={setRemind} label="Send an automatic reminder before the start" hint="A bulk reminder goes out on its own; nobody needs to be online." />
                  {remind && (
                    <div className="space-y-4 rounded-xl border border-white/[.06] bg-ink-950/40 p-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[.8rem] text-white/60">Remind</span>
                        <select value={remindBefore} onChange={(e) => setRemindBefore(Number(e.target.value))} className="rounded-full border border-white/10 bg-ink-950 px-3 py-1.5 text-[.78rem] text-ivory outline-none">
                          {[10, 15, 30, 45, 60, 120, 1440].map((m) => <option key={m} value={m}>{m === 1440 ? '1 day' : m >= 60 ? `${m / 60} hour${m > 60 ? 's' : ''}` : `${m} minutes`} before</option>)}
                        </select>
                        {!Number.isNaN(startDate.getTime()) && <span className="sx-mono text-[.72rem] text-white/40">at {fmtFull(new Date(startDate.getTime() - remindBefore * 60_000))}</span>}
                      </div>
                      <div>
                        <p className="mb-2 text-[.8rem] text-white/60">Send the reminder to</p>
                        <Segmented value={remindTo} onChange={setRemindTo} options={[['assigned', 'Assigned candidates'], ['all', 'Everyone registered'], ['custom', 'Choose recipients']]} />
                      </div>
                      {remindTo === 'custom' && (
                        <div className="space-y-3">
                          <CandidatePicker candidates={candidates} selected={remindIds} onChange={setRemindIds} />
                          <Field label="Extra email addresses (optional)" hint="Comma or space separated, e.g. invigilators.">
                            <textarea value={remindExtra} onChange={(e) => setRemindExtra(e.target.value)} rows={2} className={inputCls} placeholder="invigilator@college.edu, hod@college.edu" />
                          </Field>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}
          </motion.div>
        </AnimatePresence>

        {/* footer nav */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.06] pt-5">
          <button type="button" onClick={() => (step === 0 || (editing && step === 1) ? onCancel() : setStep((step - 1) as Step))} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-[.82rem]">
            <ArrowLeft className="h-4 w-4" /> {step === 0 || (editing && step === 1) ? 'Cancel' : 'Back'}
          </button>
          {step > 0 && step < 3 && (
            <button type="button" disabled={!canNext} onClick={() => setStep((step + 1) as Step)} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem] disabled:opacity-40">
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {step === 3 && (
            <div className="flex flex-wrap gap-2">
              {(!editing || ex?.status === 'draft') && (
                <button type="button" disabled={!!saving} onClick={() => void save(false)} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-40">
                  {saving === 'draft' ? <Loader className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Save draft
                </button>
              )}
              <button type="button" disabled={!!saving} onClick={() => void save(!editing || ex?.status === 'draft')} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem] disabled:opacity-40">
                {saving === 'publish' ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {editing && ex?.status !== 'draft' ? 'Save changes' : 'Publish to candidates'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* live summary */}
      <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
          <p className="sx-eyebrow text-[.6rem] text-volt">Summary</p>
          <h3 className="mt-2 text-lg leading-snug text-ivory">{title.trim() || 'Untitled exam'}</h3>
          <p className="mt-1 text-[.75rem] text-white/40">{EXAM_TYPES.find((t) => t.key === examType)?.label} exam</p>
          <dl className="mt-4 space-y-2.5 text-[.8rem]">
            {([
              [CalendarClock, 'Starts', startNow ? 'As soon as you publish' : Number.isNaN(startDate.getTime()) ? '—' : fmtFull(startDate)],
              [Clock, 'Duration', `${durationMin} min`],
              [ListChecks, 'Questions', `${questions.length} · ${totalMarks} marks`],
              [Users, 'Candidates', audienceMode === 'all' ? `All registered (${candidates.length})` : `${audienceIds.length} selected`],
              [Mail, 'Schedule email', announce ? 'On publish' : 'Off'],
              [BellRing, 'Reminder', remind ? `${remindBefore} min before` : 'Off'],
            ] as const).map(([Icon, k, v]) => (
              <div key={k} className="flex items-start gap-2.5">
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/35" />
                <dt className="w-24 shrink-0 text-white/40">{k}</dt>
                <dd className="min-w-0 text-ivory">{v}</dd>
              </div>
            ))}
          </dl>
          {questions.length > 0 && (
            <div className="mt-4 flex h-1.5 overflow-hidden rounded-full bg-white/[.06]">
              <span className="bg-volt" style={{ width: `${(counts.mcq / questions.length) * 100}%` }} />
              <span className="bg-signal-blue" style={{ width: `${(counts.short / questions.length) * 100}%` }} />
              <span className="bg-signal-amber" style={{ width: `${(counts.descriptive / questions.length) * 100}%` }} />
            </div>
          )}
          {questions.length > 0 && (
            <p className="mt-2 flex flex-wrap gap-x-3 text-[.68rem] text-white/40">
              <span><span className="text-volt">●</span> {counts.mcq} MCQ</span>
              <span><span className="text-signal-blue">●</span> {counts.short} short</span>
              <span><span className="text-signal-amber">●</span> {counts.descriptive} written</span>
            </p>
          )}
        </div>
        {(review > 0 || mcqMissing > 0) && step >= 1 && (
          <button type="button" onClick={() => setStep(1)} className="flex w-full items-start gap-2 rounded-2xl border border-signal-amber/25 bg-signal-amber/[.05] p-4 text-left text-[.78rem] text-signal-amber">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{mcqMissing > 0 ? `${mcqMissing} MCQ without a correct option. ` : ''}{review > 0 ? `${review} answer${review === 1 ? '' : 's'} to check before publishing.` : ''}</span>
          </button>
        )}
        <p className="px-1 text-[.72rem] leading-5 text-white/35">Multiple-choice questions are marked instantly. Short and written answers are marked by the AI against your answer key when the candidate submits.</p>
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------ send mail dialog

function SendMailDialog({ exam, candidates, onClose }: { exam: ScheduledExam; candidates: CandidateLite[]; onClose: (msg?: string) => void }) {
  const [kind, setKind] = useState<'scheduled' | 'reminder'>('reminder');
  const [to, setTo] = useState<'assigned' | 'all' | 'custom'>('assigned');
  const [ids, setIds] = useState<string[]>([]);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await examsApi.send(exam.id, { kind, recipients: to, userIds: ids, extraEmails: extra });
      onClose(r.configured ? `${r.queued} email${r.queued === 1 ? '' : 's'} queued · ${r.sent} sent${r.failed ? ` · ${r.failed} failed` : ''}.` : `${r.queued} email${r.queued === 1 ? '' : 's'} logged. Mail delivery is not configured yet.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => onClose()}>
      <motion.div role="dialog" aria-label="Email candidates" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="w-full max-w-lg space-y-4 rounded-2xl border border-white/10 bg-ink-950 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h3 className="text-lg text-ivory">Email candidates now</h3><button onClick={() => onClose()} aria-label="Close" className="text-white/50 hover:text-ivory"><X className="h-4 w-4" /></button></div>
        <Field label="Message" group><Segmented value={kind} onChange={setKind} options={[['reminder', 'Reminder'], ['scheduled', 'Schedule details']]} /></Field>
        <Field label="Recipients" group><Segmented value={to} onChange={setTo} options={[['assigned', 'Assigned'], ['all', 'Everyone registered'], ['custom', 'Choose']]} /></Field>
        {to === 'custom' && (
          <>
            <CandidatePicker candidates={candidates} selected={ids} onChange={setIds} />
            <Field label="Extra addresses"><input value={extra} onChange={(e) => setExtra(e.target.value)} className={inputCls} placeholder="a@x.com, b@y.com" /></Field>
          </>
        )}
        {error && <p className="text-[.8rem] text-signal-red">{error}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={() => onClose()} className="lx-btn-glass h-10 rounded-full px-5 text-[.8rem]">Cancel</button>
          <button onClick={() => void send()} disabled={busy || (to === 'custom' && !ids.length && !extra.trim())} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send</button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ------------------------------------------------------------------ detail

function exportResults(detail: ExamDetail) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Email', 'Department', 'Enrollment', 'Status', 'Score', 'Max', 'Percent', 'Integrity flags', 'Started', 'Submitted'];
  const rows = detail.roster.map((r) => [r.name, r.email, r.department, r.enrollmentNo, ROSTER_STATUS[r.status]?.label ?? r.status, r.score ?? '', r.maxScore ?? '', r.pct ?? '', r.violations, r.startedAt ?? '', r.endedAt ?? '']);
  const csv = [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${detail.exam.title.replace(/[^\w-]+/g, '_')}_results.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Timeline({ exam, now }: { exam: ScheduledExam; now: number }) {
  const start = new Date(exam.startAt).getTime();
  const end = new Date(exam.endAt).getTime();
  const remind = start - exam.reminder.minutesBefore * 60_000;
  const from = Math.min(remind, now) - 5 * 60_000;
  const to = Math.max(end, now) + 5 * 60_000;
  const pos = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  const live = now >= start && now < end;
  return (
    <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[.85rem] text-ivory">
          {exam.status === 'cancelled' ? 'Cancelled' : now < start ? <>Starts in <span className="sx-mono text-volt">{countdown(start - now)}</span></> : live ? <>Live · ends in <span className="sx-mono text-volt">{countdown(end - now)}</span></> : 'Finished'}
        </p>
        <p className="sx-mono text-[.7rem] text-white/40">{fmtFull(exam.startAt)} → {fmtTime(exam.endAt)}</p>
      </div>
      <div className="relative mt-6 h-2 rounded-full bg-white/[.06]">
        <span className="absolute inset-y-0 rounded-full bg-volt/70" style={{ left: pos(start), width: `calc(${pos(end)} - ${pos(start)})` }} />
        {exam.reminder.enabled && (
          <span className="absolute -top-5 -translate-x-1/2 text-[.6rem] text-white/45" style={{ left: pos(remind) }}>
            <BellRing className="mx-auto h-3 w-3 text-signal-amber" />
          </span>
        )}
        {exam.reminder.enabled && <span className="absolute top-0 h-2 w-0.5 bg-signal-amber" style={{ left: pos(remind) }} />}
        <span className="absolute -top-1 h-4 w-0.5 rounded bg-ivory" style={{ left: pos(now) }} />
      </div>
      <div className="mt-2 flex justify-between text-[.65rem] text-white/35">
        <span>{exam.reminder.enabled ? `Reminder ${fmtTime(new Date(remind))}${exam.mail.reminderQueuedAt ? ` · sent to ${exam.mail.reminderCount}` : ''}` : 'No reminder'}</span>
        <span>Start {fmtTime(exam.startAt)}</span>
        <span>End {fmtTime(exam.endAt)}</span>
      </div>
    </div>
  );
}

function ExamDetailView({ id, candidates, ReportView, onBack, onEdit, flash }: { id: string; candidates: CandidateLite[]; ReportView: ReportViewType; onBack: () => void; onEdit: (d: ExamDetail) => void; flash: (m: string) => void }) {
  const [detail, setDetail] = useState<ExamDetail | null>(null);
  const [tab, setTab] = useState<'results' | 'questions' | 'mail'>('results');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [sendOpen, setSendOpen] = useState(false);
  const [openReport, setOpenReport] = useState<string | null>(null);
  const [report, setReport] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState('');
  const [accommodations, setAccommodations] = useState<Record<string, Accommodation>>({});
  const [adjusting, setAdjusting] = useState<RosterRow | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await examsApi.get(id));
      examsApi.accommodations(id).then((r) => setAccommodations(Object.fromEntries(r.accommodations.map((a) => [a.userId, a])))).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the exam.');
    }
  }, [id]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 15_000);
    const t2 = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
    };
  }, [load]);

  const act = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    setError('');
    try {
      await fn();
      if (done) flash(done);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work.');
    } finally {
      setBusy('');
    }
  };

  const showReport = async (row: RosterRow) => {
    if (!row.sessionId) return;
    if (openReport === row.sessionId) return setOpenReport(null);
    setOpenReport(row.sessionId);
    setReport(null);
    try {
      const r = await apiGet<{ report: unknown }>(`/api/exam/sessions/${row.sessionId}/report`);
      setReport(r.report);
    } catch {
      setReport(null);
    }
  };

  if (!detail) {
    return error
      ? <div className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-4 text-sm text-red-200">{error} <button onClick={onBack} className="ml-2 underline">Back</button></div>
      : <div className="flex items-center justify-center py-24 text-white/50"><Loader className="mr-3 h-5 w-5 animate-spin" /> Loading exam…</div>;
  }
  const { exam, roster } = detail;
  const done = roster.filter((r) => ['submitted', 'auto_submitted'].includes(r.status));
  const avg = done.length ? Math.round(done.reduce((s, r) => s + (r.pct ?? 0), 0) / done.length) : null;
  const writing = roster.filter((r) => r.status === 'in_progress').length;
  const flags = roster.reduce((s, r) => s + r.violations, 0);
  const query = q.trim().toLowerCase();
  const rows = roster
    .filter((r) => !query || [r.name, r.email, r.department, r.enrollmentNo].some((v) => v.toLowerCase().includes(query)))
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || a.name.localeCompare(b.name));
  const mailTotals = Object.entries(detail.mailStats);

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[.8rem] text-white/50 hover:text-ivory"><ArrowLeft className="h-4 w-4" /> All exams</button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><Badge phase={exam.phase} /><span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[.68rem] text-white/55">{exam.examTypeLabel}</span>{exam.shuffle && <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-0.5 text-[.68rem] text-white/55"><Shuffle className="h-3 w-3" /> shuffled</span>}</div>
          <h2 className="mt-2 text-3xl leading-tight text-ivory">{exam.title}</h2>
          <p className="mt-1 text-[.85rem] text-white/45">{fmtFull(exam.startAt)} · {exam.durationMin} min · {exam.questionCount} questions · {exam.totalPoints} marks{exam.source?.fileName ? ` · from ${exam.source.fileName}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {exam.status === 'draft' && <button onClick={() => void act('publish', () => examsApi.publish(exam.id), 'Published to candidates.')} disabled={!!busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.8rem] disabled:opacity-40">{busy === 'publish' ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Publish</button>}
          <button onClick={() => void act('template', () => templatesApi.fromExam(exam.id, `${exam.title} template`), 'Saved as a template. Find it under Templates.')} disabled={!!busy || !detail.questions.length} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40"><Layers className="h-3.5 w-3.5" aria-hidden="true" /> Save as template</button>
          {exam.status !== 'cancelled' && exam.phase !== 'ended' && <button onClick={() => onEdit(detail)} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><Pencil className="h-3.5 w-3.5" /> Edit</button>}
          {exam.status === 'published' && exam.phase !== 'ended' && <button onClick={() => setSendOpen(true)} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem]"><Mail className="h-3.5 w-3.5" /> Email now</button>}
          <button onClick={() => exportResults(detail)} disabled={!roster.length} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-4 text-[.8rem] disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Results CSV</button>
          {exam.status === 'published' && !detail.locked && exam.phase === 'upcoming' && <button onClick={() => void act('unpublish', () => examsApi.unpublish(exam.id), 'Moved back to drafts. Candidates no longer see it.')} className="lx-btn-glass h-10 rounded-full px-4 text-[.8rem]">Unpublish</button>}
          {exam.status !== 'cancelled' && exam.phase !== 'ended' && exam.status === 'published' && (
            <button onClick={() => window.confirm(`Cancel "${exam.title}"? Candidates who were emailed get a cancellation email.`) && void act('cancel', () => examsApi.cancel(exam.id, true), 'Exam cancelled.')} className="inline-flex h-10 items-center gap-2 rounded-full border border-signal-red/40 px-4 text-[.8rem] text-signal-red hover:bg-signal-red/10"><XCircle className="h-3.5 w-3.5" /> Cancel exam</button>
          )}
          {!detail.locked && (
            <button onClick={() => window.confirm(`Delete "${exam.title}" and its questions? This cannot be undone.`) && void act('delete', async () => { await examsApi.remove(exam.id); onBack(); }, 'Exam deleted.')} className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/45 hover:border-signal-red/40 hover:text-signal-red" aria-label="Delete exam"><Trash2 className="h-4 w-4" /></button>
          )}
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3.5 text-[.85rem] text-red-200">{error}</div>}
      {!detail.mailConfigured && exam.status !== 'cancelled' && <p className="flex items-center gap-2 rounded-xl border border-signal-amber/25 bg-signal-amber/[.06] p-3 text-[.8rem] text-signal-amber"><AlertTriangle className="h-4 w-4 shrink-0" /> Email delivery is not configured, so schedule notices and reminders are logged but not sent.</p>}

      <Timeline exam={exam} now={now} />

      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-white/[.08] bg-ink-900/70 sm:grid-cols-5">
        {([
          ['Assigned', roster.length, ''],
          ['Writing now', writing, writing ? 'text-signal-blue' : ''],
          ['Submitted', done.length, done.length ? 'text-volt' : ''],
          ['Average', avg == null ? '—' : `${avg}%`, tone(avg)],
          ['Integrity flags', flags, flags ? 'text-signal-red' : ''],
        ] as Array<[string, string | number, string]>).map(([k, v, c]) => (
          <div key={k} className="border-b border-r border-white/[.06] p-5 last:border-r-0">
            <p className="sx-eyebrow text-[.6rem] text-white/40">{k}</p>
            <p className={`sx-mono mt-3 text-3xl font-semibold leading-none ${c || 'text-ivory'}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([['results', `Results (${roster.length})`], ['questions', `Questions (${detail.questions.length})`], ['mail', `Mail log (${detail.mailLog.length})`]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full border px-4 py-1.5 text-[.8rem] transition ${tab === k ? 'border-volt/50 bg-volt/10 text-volt' : 'border-white/10 text-white/55 hover:text-ivory'}`}>{label}</button>
        ))}
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 text-[.75rem] text-white/40 hover:text-ivory"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
      </div>

      {tab === 'results' && (
        <section className="rounded-2xl border border-white/[.08] bg-ink-900/70">
          <div className="border-b border-white/[.06] p-3">
            <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search candidates" className="w-full rounded-full border border-white/10 bg-ink-950 py-2 pl-8 pr-3 text-[.8rem] text-ivory outline-none" /></div>
          </div>
          {rows.length === 0 ? (
            <p className="p-10 text-center text-sm text-white/40">{roster.length ? 'No candidates match.' : 'No registered candidates are assigned to this exam.'}</p>
          ) : (
            <ul className="divide-y divide-white/[.05]">
              {rows.map((r, i) => {
                const st = ROSTER_STATUS[r.status] ?? { label: r.status, cls: 'text-white/50' };
                const open = openReport === r.sessionId && !!r.sessionId;
                return (
                  <li key={r.userId}>
                    <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:grid-cols-[2rem_minmax(0,1.4fr)_8rem_6rem_5rem_6rem]">
                      <span className="sx-mono text-[.7rem] text-white/30">{r.pct != null ? i + 1 : '·'}</span>
                      <span className="min-w-0"><span className="block truncate text-[.85rem] text-ivory">{r.name || r.email}</span><span className="block truncate text-[.7rem] text-white/35">{r.email}{r.department ? ` · ${r.department}` : ''}</span></span>
                      <span className={`hidden text-[.75rem] sm:block ${st.cls}`}>{st.label}{accommodations[r.userId] && <span className="block text-[.68rem] text-champagne">accommodated</span>}</span>
                      <span className={`sx-mono text-right text-[.85rem] font-semibold ${tone(r.pct)}`}>{r.pct == null ? '—' : `${r.pct}%`}<span className="block text-[.65rem] font-normal text-white/35">{r.score != null ? `${r.score}/${r.maxScore}` : ''}</span></span>
                      <span className={`hidden text-right text-[.72rem] sm:block ${r.violations ? 'text-signal-red' : 'text-white/30'}`}>{r.violations ? `${r.violations} flag${r.violations === 1 ? '' : 's'}` : 'clean'}</span>
                      <span className={`${r.status === 'pending_manual_review' ? 'col-span-full flex' : 'hidden'} justify-end gap-1.5 sm:col-span-1 sm:flex`}>{r.sessionId && r.status === 'pending_manual_review' && <button onClick={() => void act(`face-${r.sessionId}`, () => apiPost(`/api/admin/sessions/${r.sessionId}/face-approve`), `${r.name || r.email} can start the exam.`)} disabled={!!busy} className="inline-flex h-8 items-center gap-1 rounded-full border border-volt/40 px-3 text-[.72rem] text-volt hover:bg-volt/10 disabled:opacity-40"><UserCheck className="h-3 w-3" />Approve</button>}{!['submitted', 'auto_submitted'].includes(r.status) && exam.status === 'published' && <button onClick={() => setAdjusting(r)} aria-label={`Accommodation for ${r.name || r.email}`} className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[.72rem] ${accommodations[r.userId] ? 'border-champagne/40 text-champagne' : 'border-white/15 text-white/65 hover:text-ivory'}`}><Accessibility className="h-3 w-3" aria-hidden="true" />{accommodations[r.userId] ? `+${accommodations[r.userId].extraMinutes + accommodations[r.userId].breakMinutes}m` : 'Adjust'}</button>}{r.sessionId && <button onClick={() => void showReport(r)} className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[.72rem] ${open ? 'border-volt/40 text-volt' : 'border-white/15 text-white/65 hover:text-ivory'}`}><FileText className="h-3 w-3" />{open ? 'Hide' : 'Report'}</button>}</span>
                    </div>
                    {open && <div className="border-t border-white/[.05] bg-ink-950/40 p-4">{report ? <ReportView report={report} /> : <p className="flex items-center gap-2 text-sm text-white/45"><Loader className="h-4 w-4 animate-spin" /> Loading report…</p>}</div>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === 'questions' && (
        <section className="space-y-2.5">
          {detail.questions.map((qq, i) => (
            <div key={qq.id ?? i} className="rounded-2xl border border-white/[.08] bg-ink-900/60 p-4">
              <div className="flex flex-wrap items-center gap-2 text-[.7rem] text-white/45"><span className="sx-mono rounded-md bg-white/[.06] px-1.5 py-0.5 text-white/70">{i + 1}</span>{TYPE_LABEL[qq.type]} · {qq.points} mark{qq.points === 1 ? '' : 's'}{qq.section ? ` · ${qq.section}` : ''}{qq.answerSource === 'ai' && <span className="text-signal-amber">· AI answer</span>}</div>
              <p className="mt-2 whitespace-pre-wrap text-[.88rem] text-ivory">{qq.prompt}</p>
              {qq.type === 'mcq' ? (
                <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">{qq.options.map((o, k) => <li key={k} className={`rounded-lg border px-3 py-1.5 text-[.8rem] ${o === qq.answer ? 'border-volt/40 bg-volt/10 text-volt' : 'border-white/[.07] text-white/60'}`}>{String.fromCharCode(65 + k)}. {o}</li>)}</ul>
              ) : (
                <p className="mt-2 rounded-lg border border-white/[.07] bg-ink-950/50 p-2.5 text-[.78rem] text-white/60"><span className="text-volt">Key:</span> {qq.answer || '—'}</p>
              )}
            </div>
          ))}
        </section>
      )}

      {tab === 'mail' && (
        <section className="space-y-4">
          {mailTotals.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              {mailTotals.map(([kind, st]) => (
                <div key={kind} className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-4">
                  <p className="text-[.8rem] text-ivory">{MAIL_KIND[kind] ?? kind}</p>
                  <p className="mt-2 flex flex-wrap gap-x-3 text-[.72rem]">{Object.entries(st).map(([s, n]) => <span key={s} className={MAIL_STATUS[s] ?? 'text-white/50'}>{n} {s.replace('_', ' ')}</span>)}</p>
                </div>
              ))}
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-white/[.08] bg-ink-900/70">
            {detail.mailLog.length === 0 ? <p className="p-10 text-center text-sm text-white/40">No emails yet. They are sent when the exam is published and before it starts.</p> : (
              <table className="w-full text-left text-[.78rem]">
                <thead className="border-b border-white/[.06] text-[.65rem] uppercase tracking-wider text-white/35"><tr><th className="px-4 py-2.5 font-medium">To</th><th className="px-4 py-2.5 font-medium">Message</th><th className="px-4 py-2.5 font-medium">Status</th><th className="hidden px-4 py-2.5 font-medium sm:table-cell">When</th></tr></thead>
                <tbody className="divide-y divide-white/[.04]">
                  {detail.mailLog.map((m) => (
                    <tr key={m.id}>
                      <td className="max-w-[14rem] truncate px-4 py-2.5 text-white/75">{m.name ? `${m.name} · ` : ''}{m.to}</td>
                      <td className="px-4 py-2.5 text-white/60">{MAIL_KIND[m.kind] ?? m.kind}</td>
                      <td className={`px-4 py-2.5 ${MAIL_STATUS[m.status] ?? 'text-white/50'}`} title={m.error ?? undefined}>{m.status.replace('_', ' ')}{m.error && m.status !== 'not_configured' ? ' ⓘ' : ''}</td>
                      <td className="sx-mono hidden px-4 py-2.5 text-[.7rem] text-white/40 sm:table-cell">{fmtFull(m.sentAt ?? m.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {adjusting && <AccommodationDialog examId={exam.id} candidate={adjusting} current={accommodations[adjusting.userId] ?? null} onClose={(changed) => { setAdjusting(null); if (changed) { flash('Accommodation saved.'); void load(); } }} />}
      <AnimatePresence>{sendOpen && <SendMailDialog exam={exam} candidates={candidates} onClose={(msg) => { setSendOpen(false); if (msg) { flash(msg); void load(); } }} />}</AnimatePresence>
    </div>
  );
}

// ------------------------------------------------------------------ list (root)

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'edit'; detail: ExamDetail } | { kind: 'detail'; id: string } | { kind: 'templates' };
type ListFilter = 'all' | 'upcoming' | 'live' | 'draft' | 'ended' | 'cancelled';

const ExamScheduler = ({ candidates, ReportView }: Props) => {
  const [view, setView] = useState<View>({ kind: 'list' });
  const [exams, setExams] = useState<ScheduledExam[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<ListFilter>('all');
  const [toast, setToast] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const r = await examsApi.list();
      setExams(r.exams);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load exams.');
    }
  }, []);

  useEffect(() => {
    if (view.kind !== 'list') return;
    void load();
    const t = window.setInterval(() => void load(), 20_000);
    const t2 = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
    };
  }, [view.kind, load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const flash = (m: string) => setToast(m);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0, upcoming: 0, live: 0, draft: 0, ended: 0, cancelled: 0 };
    for (const e of exams ?? []) {
      c.all++;
      c[e.phase]++;
    }
    return c;
  }, [exams]);
  const shown = useMemo(() => {
    const list = (exams ?? []).filter((e) => filter === 'all' || e.phase === filter);
    const rank: Record<string, number> = { live: 0, upcoming: 1, draft: 2, ended: 3, cancelled: 4 };
    return list.sort((a, b) => rank[a.phase] - rank[b.phase] || (a.phase === 'upcoming' || a.phase === 'live' ? +new Date(a.startAt) - +new Date(b.startAt) : +new Date(b.startAt) - +new Date(a.startAt)));
  }, [exams, filter]);
  const next = useMemo(() => (exams ?? []).filter((e) => e.phase === 'upcoming').sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt))[0], [exams]);

  const toastEl = (
    <AnimatePresence>
      {toast && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} className="fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-volt/30 bg-ink-950/95 px-5 py-3 text-[.82rem] text-ivory shadow-2xl backdrop-blur">
          <CheckCircle2 className="h-4 w-4 text-volt" /> {toast}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (view.kind === 'new' || view.kind === 'edit') {
    return (
      <>
        <ExamBuilder
          candidates={candidates}
          existing={view.kind === 'edit' ? view.detail : null}
          onCancel={() => setView(view.kind === 'edit' ? { kind: 'detail', id: view.detail.exam.id } : { kind: 'list' })}
          onDone={(id, msg) => {
            if (msg) flash(msg);
            setView(id ? { kind: 'detail', id } : { kind: 'list' });
          }}
        />
        {toastEl}
      </>
    );
  }
  if (view.kind === 'templates') {
    return <TemplatesView onBack={() => setView({ kind: 'list' })} onOpenExam={(id) => { flash('Draft exam created from the template. Review it, then publish.'); setView({ kind: 'detail', id }); }} />;
  }
  if (view.kind === 'detail') {
    return (
      <>
        <ExamDetailView id={view.id} candidates={candidates} ReportView={ReportView} flash={flash} onBack={() => setView({ kind: 'list' })} onEdit={(d) => setView({ kind: 'edit', detail: d })} />
        {toastEl}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl border border-volt/20 bg-gradient-to-br from-volt/[.07] via-ink-900/80 to-ink-900/70 p-6">
          <p className="sx-eyebrow text-[.62rem] text-volt">Exam builder</p>
          <h2 className="mt-2 text-2xl leading-tight text-ivory">Turn any question paper into a timed, proctored exam.</h2>
          <p className="mt-2 max-w-lg text-[.85rem] text-white/50">Upload a PDF, DOCX or text paper. The AI extracts the questions and answers; you pick the date, time, duration and candidates. The mail agent emails the schedule and a reminder 30 minutes before.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={() => setView({ kind: 'new' })} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-[.85rem]"><Upload className="h-4 w-4" /> New exam from a paper</button>
            <button onClick={() => setView({ kind: 'templates' })} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-[.85rem]"><Layers className="h-4 w-4" aria-hidden="true" /> Templates</button>
          </div>
        </div>
        <div className="rounded-2xl border border-white/[.08] bg-ink-900/70 p-6">
          <p className="sx-eyebrow text-[.62rem] text-white/40">Next exam</p>
          {next ? (
            <button onClick={() => setView({ kind: 'detail', id: next.id })} className="group mt-2 block w-full text-left">
              <p className="truncate text-xl text-ivory group-hover:text-volt">{next.title}</p>
              <p className="mt-1 text-[.8rem] text-white/45">{fmtFull(next.startAt)} · {next.durationMin} min · {next.assigned ?? 0} candidates</p>
              <p className="sx-mono mt-4 text-3xl text-volt">{countdown(+new Date(next.startAt) - now)}</p>
              <p className="mt-1 text-[.72rem] text-white/35">{next.reminder.enabled ? `Reminder goes out ${next.reminder.minutesBefore} min before` : 'No reminder set'}</p>
            </button>
          ) : (
            <p className="mt-3 text-[.85rem] text-white/40">Nothing scheduled. Exams you publish appear here with a live countdown.</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'live', 'upcoming', 'draft', 'ended', 'cancelled'] as ListFilter[]).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-full border px-4 py-1.5 text-[.78rem] transition ${filter === k ? 'border-volt/50 bg-volt/10 text-volt' : 'border-white/10 text-white/55 hover:text-ivory'}`}>
            {k === 'all' ? 'All' : k === 'upcoming' ? 'Scheduled' : PHASE[k].label} <span className="opacity-60">{counts[k]}</span>
          </button>
        ))}
      </div>

      {error && <div role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3.5 text-[.85rem] text-red-200">{error}</div>}

      {exams === null ? (
        <div className="flex items-center justify-center py-20 text-white/50"><Loader className="mr-3 h-5 w-5 animate-spin" /> Loading exams…</div>
      ) : shown.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 py-16 text-center">
          <Radio className="h-8 w-8 text-white/20" />
          <p className="mt-3 text-[.9rem] text-white/50">{filter === 'all' ? 'No exams yet.' : 'No exams in this view.'}</p>
          {filter === 'all' && <button onClick={() => setView({ kind: 'new' })} className="mt-4 inline-flex items-center gap-1.5 text-[.82rem] text-volt hover:underline"><Plus className="h-4 w-4" /> Create the first one</button>}
          {filter === 'all' && <div className="mt-8 w-full max-w-2xl px-4"><GettingStarted /></div>}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {shown.map((e) => {
            const start = +new Date(e.startAt);
            const progress = e.assigned ? Math.round(((e.submitted ?? 0) / e.assigned) * 100) : 0;
            return (
              <li key={e.id}>
                <button onClick={() => setView({ kind: 'detail', id: e.id })} className={`group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-2xl border p-4 text-left transition sm:grid-cols-[5.5rem_minmax(0,1fr)_10rem_8rem_auto] ${e.phase === 'live' ? 'border-volt/30 bg-volt/[.04]' : 'border-white/[.08] bg-ink-900/70 hover:border-white/20'}`}>
                  <span className="hidden text-center sm:block">
                    <span className="block text-[.65rem] uppercase tracking-wider text-white/40">{new Date(e.startAt).toLocaleDateString(undefined, { month: 'short' })}</span>
                    <span className="block text-3xl leading-none text-ivory">{new Date(e.startAt).getDate()}</span>
                    <span className="sx-mono mt-1 block text-[.68rem] text-white/45">{fmtTime(e.startAt)}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2"><Badge phase={e.phase} /><span className="text-[.7rem] text-white/40">{e.examTypeLabel}</span></span>
                    <span className="mt-1.5 block truncate text-[1.05rem] text-ivory group-hover:text-volt">{e.title}</span>
                    <span className="block text-[.75rem] text-white/40 sm:hidden">{fmtFull(e.startAt)}</span>
                    <span className="mt-0.5 block text-[.75rem] text-white/40">{e.durationMin} min · {e.questionCount} questions · {e.totalPoints} marks</span>
                  </span>
                  <span className="hidden sm:block">
                    <span className="flex justify-between text-[.7rem] text-white/45"><span>{e.submitted ?? 0}/{e.assigned ?? 0} submitted</span><span>{e.started ?? 0} started</span></span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[.06]"><span className="block h-full rounded-full bg-volt" style={{ width: `${progress}%` }} /></span>
                  </span>
                  <span className="hidden text-right sm:block">
                    {e.phase === 'upcoming' ? <><span className="sx-mono block text-[.95rem] text-signal-blue">{countdown(start - now)}</span><span className="text-[.65rem] text-white/35">to start</span></>
                      : e.phase === 'live' ? <><span className="sx-mono block text-[.95rem] text-volt">{countdown(+new Date(e.endAt) - now)}</span><span className="text-[.65rem] text-white/35">left</span></>
                        : <><span className={`sx-mono block text-[.95rem] ${tone(e.averagePct)}`}>{e.averagePct == null ? '—' : `${e.averagePct}%`}</span><span className="text-[.65rem] text-white/35">average</span></>}
                  </span>
                  <ChevronRight className="h-4 w-4 text-white/25 group-hover:text-volt" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {toastEl}
    </div>
  );
};

export default ExamScheduler;

/** Copy-to-clipboard helper used by the mail agent panel. */
export function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => { setOk(true); window.setTimeout(() => setOk(false), 1500); })} className="inline-flex items-center gap-1 text-[.7rem] text-white/45 hover:text-ivory">
      {ok ? <Check className="h-3 w-3 text-volt" /> : <Copy className="h-3 w-3" />} {ok ? 'Copied' : 'Copy'}
    </button>
  );
}
