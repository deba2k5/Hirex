import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { createTheme } from '@uiw/codemirror-themes';
import { tags as t } from '@lezer/highlight';
import { Bot, Bug, Check, CheckCircle2, ChevronDown, Clock, Copy, Loader2, Lock, Play, RotateCcw, Send, Sparkles, XCircle, Zap } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { CodeRecorder, type Target } from '@/lib/codeRecorder';
import type { QuestionBankRow } from '@/lib/examRounds';

/* ------------------------------------------------------------------ editor theme */
const luxeTheme = createTheme({
  theme: 'dark',
  settings: {
    background: '#090b10',
    foreground: '#ece6d8',
    caret: '#d8b97a',
    selection: 'rgba(216,185,122,.22)',
    selectionMatch: 'rgba(216,185,122,.14)',
    lineHighlight: 'rgba(255,255,255,.035)',
    gutterBackground: '#090b10',
    gutterForeground: 'rgba(236,230,216,.28)',
    gutterBorder: 'transparent',
  },
  styles: [
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.modifier], color: '#e6c98a' },
    { tag: [t.string, t.special(t.string)], color: '#9fd3a6' },
    { tag: [t.number, t.bool, t.null], color: '#f0a56d' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: 'rgba(236,230,216,.38)', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: '#8fb8ff' },
    { tag: [t.typeName, t.className, t.namespace], color: '#c3a6ff' },
    { tag: [t.operator, t.punctuation, t.bracket], color: 'rgba(236,230,216,.7)' },
    { tag: [t.variableName, t.propertyName], color: '#ece6d8' },
  ],
});

const LANG_EXT = { Python: python(), C: cpp(), 'C++': cpp(), Java: java() } as const;
type Lang = keyof typeof LANG_EXT;

/* ------------------------------------------------------------------ types */
interface RunResult {
  ok: boolean;
  status: string;
  stdout: string;
  stderr: string;
  compile: string;
  timeMs: number | null;
}
interface CaseResult {
  name: string;
  hidden: boolean;
  passed: boolean;
  status: string;
  timeMs: number | null;
  input?: string;
  expected?: string;
  actual?: string;
  error?: string;
}
interface Judged {
  passed: number;
  total: number;
  fraction: number;
  results: CaseResult[];
  code: string;
  language: string;
  samplesOnly: boolean;
}
interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

interface Props {
  sessionId: string;
  title: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string>; questionScores: Record<string, number> }) => void;
}

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;
const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Simple, safe inline formatting for assistant replies: **bold** and `code`, newlines preserved. */
function Formatted({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <p className="whitespace-pre-wrap text-[.88rem] leading-6 text-white/80">
      {parts.map((p, i) =>
        p.startsWith('**') ? <strong key={i} className="font-semibold text-ivory">{p.slice(2, -2)}</strong> :
        p.startsWith('`') ? <code key={i} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[.8rem] text-champagne-light">{p.slice(1, -1)}</code> : <span key={i}>{p}</span>,
      )}
    </p>
  );
}

/* ------------------------------------------------------------------ component */
const CodeWorkspace = ({ sessionId, title, durationMin, questions, onSubmit }: Props) => {
  const [index, setIndex] = useState(0);
  const [language, setLanguage] = useState<Lang>('Python');
  const [codes, setCodes] = useState<Record<string, string>>({}); // key: `${qid}:${lang}`
  const [timeLeft, setTimeLeft] = useState(durationMin * 60);
  const [judged, setJudged] = useState<Record<string, Judged>>({}); // latest judged result per question
  const [stdin, setStdin] = useState('');
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [consoleTab, setConsoleTab] = useState<'input' | 'output' | 'tests'>('input');
  const [busy, setBusy] = useState<null | 'run' | 'samples' | 'submit' | 'finish'>(null);
  const [notice, setNotice] = useState('');
  const [leftTab, setLeftTab] = useState<'problem' | 'assistant'>('problem');
  const [chat, setChat] = useState<Record<string, ChatMsg[]>>({});
  const [credits, setCredits] = useState<Record<string, number>>({});
  const [creditLimit, setCreditLimit] = useState(2000);
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const finishedRef = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  const q = questions[index];
  const maxPoints = useMemo(() => questions.reduce((s, x) => s + x.points, 0), [questions]);
  const langs = useMemo(() => ((q?.supportedLanguages?.length ? q.supportedLanguages : ['Python', 'C', 'C++', 'Java']).filter((l) => l in LANG_EXT) as Lang[]), [q]);
  const key = q ? `${q.id}:${language}` : '';
  const code = q ? codes[key] ?? q.starterCode?.[language] ?? '' : '';
  const isAssisted = q?.mode === 'ai_assisted';
  const isDebug = q?.mode === 'debugging';
  const judgedHere = q ? judged[q.id] : undefined;
  const dirty = !!judgedHere && (judgedHere.code !== code || judgedHere.language !== language);

  // Edit recording for code replay. The target is set during render so the editor's own sync on a question or
  // language switch (which runs in the editor's effect, before ours) is filed under the new question.
  const recorderRef = useRef<CodeRecorder | null>(null);
  const targetRef = useRef<Target | null>(null);
  targetRef.current = q ? { questionId: q.id, language } : null;
  useEffect(() => {
    const r = new CodeRecorder(sessionId);
    recorderRef.current = r;
    const exit = () => r.flushOnExit();
    window.addEventListener('pagehide', exit);
    return () => {
      window.removeEventListener('pagehide', exit);
      r.flushOnExit();
      r.stop();
      if (recorderRef.current === r) recorderRef.current = null;
    };
  }, [sessionId]);
  const recordEdits = useMemo(() => EditorView.updateListener.of((u) => {
    const t = targetRef.current;
    if (t) recorderRef.current?.onUpdate(u, t);
  }), []);

  useEffect(() => {
    if (q && !langs.includes(language)) setLanguage(langs[0] ?? 'Python');
  }, [q, langs, language]);

  useEffect(() => {
    setRunResult(null);
    setNotice('');
    setConsoleTab('input');
    setStdin(q?.examples?.[0]?.input ?? '');
  }, [q?.id]);

  // load assistant history + credits for the AI-assisted question
  useEffect(() => {
    if (!q || !isAssisted || chat[q.id]) return;
    apiGet<{ used: number; limit: number; messages: ChatMsg[] }>(`/api/code/assist/${sessionId}/${q.id}`)
      .then((d) => {
        setChat((c) => ({ ...c, [q.id]: d.messages ?? [] }));
        setCredits((c) => ({ ...c, [q.id]: d.used }));
        setCreditLimit(d.limit);
      })
      .catch(() => setChat((c) => ({ ...c, [q.id]: [] })));
  }, [q, isAssisted, sessionId, chat]);

  useEffect(() => chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), [chat, asking]);

  const setCode = (value: string) => q && setCodes((c) => ({ ...c, [key]: value }));
  const reset = () => q && setCodes((c) => ({ ...c, [key]: q.starterCode?.[language] ?? '' }));

  /* ---------------------------------------------------------------- run / judge */
  const run = async () => {
    if (!q) return;
    setBusy('run');
    setNotice('');
    setConsoleTab('output');
    try {
      setRunResult(await apiPost<RunResult>('/api/code/run', { language, code, stdin, questionId: q.id }));
    } catch (e) {
      setRunResult(null);
      setNotice(errMsg(e, 'Could not run the code.'));
    } finally {
      setBusy(null);
    }
  };

  const judge = useCallback(
    async (question: QuestionBankRow, lang: Lang, src: string, samplesOnly: boolean): Promise<Judged> => {
      await recorderRef.current?.flush().catch(() => {});
      const r = await apiPost<{ passed: number; total: number; fraction: number; results: CaseResult[] }>('/api/code/judge', {
        sessionId,
        questionId: question.id,
        language: lang,
        code: src,
        samplesOnly,
      });
      const j: Judged = { ...r, code: src, language: lang, samplesOnly };
      if (!samplesOnly) setJudged((prev) => ({ ...prev, [question.id]: j }));
      return j;
    },
    [sessionId],
  );

  const runSamples = async () => {
    if (!q) return;
    setBusy('samples');
    setNotice('');
    setConsoleTab('tests');
    try {
      const j = await judge(q, language, code, true);
      setJudged((prev) => ({ ...prev, [`${q.id}:samples`]: j }));
    } catch (e) {
      setNotice(errMsg(e, 'Could not run the samples.'));
    } finally {
      setBusy(null);
    }
  };

  const submitOne = async () => {
    if (!q) return;
    setBusy('submit');
    setNotice('');
    setConsoleTab('tests');
    try {
      await judge(q, language, code, false);
    } catch (e) {
      setNotice(errMsg(e, 'Could not judge the solution.'));
    } finally {
      setBusy(null);
    }
  };

  /* ---------------------------------------------------------------- finish round */
  const finish = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setBusy('finish');
    setNotice('Judging your final solutions…');
    const final: Record<string, Judged | undefined> = { ...judged };
    for (const question of questions) {
      const lang = (langs.includes(language) ? language : 'Python') as Lang;
      const latest = Object.entries(codes).filter(([k]) => k.startsWith(`${question.id}:`));
      // judge whichever language the candidate last wrote in for this question (fall back to the current one)
      const [k, src] = latest.length ? latest[latest.length - 1] : [`${question.id}:${lang}`, question.starterCode?.[lang] ?? ''];
      const useLang = k.split(':')[1] as Lang;
      const prev = final[question.id];
      if (prev && prev.code === src && prev.language === useLang) continue;
      try {
        final[question.id] = await judge(question, useLang, src, false);
      } catch {
        /* keep any earlier result */
      }
    }
    const score = questions.reduce((sum, question) => sum + question.points * (final[question.id]?.fraction ?? 0), 0);
    const answers: Record<string, string> = {};
    for (const question of questions) {
      const latest = Object.entries(codes).filter(([k]) => k.startsWith(`${question.id}:`));
      answers[question.id] = latest.length ? latest[latest.length - 1][1] : '';
    }
    const questionScores: Record<string, number> = {};
    for (const question of questions) questionScores[question.id] = Math.round(question.points * (final[question.id]?.fraction ?? 0) * 10) / 10;
    onSubmit({ score: Math.round(score * 10) / 10, pct: maxPoints ? Math.round((score / maxPoints) * 100) : 0, answers, questionScores });
  }, [codes, judged, judge, language, langs, maxPoints, onSubmit, questions]);

  useEffect(() => {
    if (timeLeft <= 0) {
      void finish();
      return;
    }
    const timer = setTimeout(() => setTimeLeft((v) => v - 1), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  /* ---------------------------------------------------------------- assistant */
  const ask = async () => {
    if (!q || !prompt.trim() || asking) return;
    const message = prompt.trim();
    setPrompt('');
    setAsking(true);
    setChat((c) => ({ ...c, [q.id]: [...(c[q.id] ?? []), { role: 'user', content: message }] }));
    try {
      const r = await apiPost<{ reply: string | null; used: number; limit: number; exhausted?: boolean }>('/api/code/assist', {
        sessionId,
        questionId: q.id,
        message,
        code,
        language,
      });
      setCredits((c) => ({ ...c, [q.id]: r.used }));
      setCreditLimit(r.limit);
      setChat((c) => ({
        ...c,
        [q.id]: [...(c[q.id] ?? []), { role: 'assistant', content: r.reply ?? 'You have used all of your assistance credits for this question. You can keep going on your own.' }],
      }));
    } catch (e) {
      setChat((c) => ({ ...c, [q.id]: [...(c[q.id] ?? []), { role: 'assistant', content: errMsg(e, 'The assistant is unavailable right now.') }] }));
    } finally {
      setAsking(false);
    }
  };

  if (!q) return <div className="hirex-app-shell flex min-h-screen items-center justify-center text-white">No coding questions configured.</div>;

  const used = credits[q.id] ?? 0;
  const samples = judged[`${q.id}:samples`];
  const shownTests = (judgedHere && !dirty ? judgedHere : undefined) ?? samples;
  const lowTime = timeLeft < 300;

  return (
    <div className="hirex-app-shell min-h-screen px-3 pb-40 pt-16 sm:px-5">
      <div className="mx-auto max-w-[1500px]">
        {/* ------------------------------------------------ top bar */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="font-display text-3xl text-ivory sm:text-4xl">{title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {questions.map((x, i) => {
              const j = judged[x.id];
              return (
                <button
                  key={x.id}
                  onClick={() => setIndex(i)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[.8rem] transition ${
                    i === index ? 'border-champagne/60 bg-champagne/15 text-champagne-light' : 'border-white/10 bg-white/[.04] text-white/60 hover:text-ivory'
                  }`}
                >
                  {x.mode === 'debugging' ? <Bug className="h-3.5 w-3.5" /> : x.mode === 'ai_assisted' ? <Sparkles className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
                  Problem {i + 1}
                  {j && <span className={`rounded-full px-2 py-0.5 text-[.68rem] font-semibold ${j.fraction === 1 ? 'bg-emerald-400/20 text-emerald-300' : 'bg-white/10 text-white/60'}`}>{j.passed}/{j.total}</span>}
                </button>
              );
            })}
            <span className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium ${lowTime ? 'border-red-400/40 bg-red-500/10 text-red-300' : 'border-white/10 bg-white/[.05] text-ivory'}`}>
              <Clock className="h-4 w-4 text-champagne" /> {formatTime(timeLeft)}
            </span>
            <button
              onClick={() => void finish()}
              disabled={busy === 'finish'}
              className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-6 text-[.85rem] disabled:opacity-60"
            >
              {busy === 'finish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Finish round
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* ------------------------------------------------ left: problem / assistant */}
          <section className="hirex-card flex max-h-[calc(100vh-9rem)] min-h-[520px] flex-col overflow-hidden">
            <div className="flex items-center gap-1 border-b border-white/10 px-3 pt-3">
              {(['problem', ...(isAssisted ? ['assistant'] : [])] as Array<'problem' | 'assistant'>).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setLeftTab(tab)}
                  className={`relative rounded-t-xl px-4 py-2.5 text-[.82rem] font-medium capitalize transition ${leftTab === tab ? 'text-champagne-light' : 'text-white/50 hover:text-ivory'}`}
                >
                  {tab === 'assistant' ? <span className="inline-flex items-center gap-2"><Bot className="h-4 w-4" /> AI assistant</span> : 'Problem'}
                  {leftTab === tab && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded bg-champagne" />}
                </button>
              ))}
              {isAssisted && (
                <span className="ml-auto mb-1 mr-1 text-[.7rem] text-white/45">{creditLimit - used} credits left</span>
              )}
            </div>

            {leftTab === 'problem' || !isAssisted ? (
              <div className="flex-1 space-y-6 overflow-y-auto p-6">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-champagne/25 bg-champagne/10 px-3 py-1 text-[.68rem] font-semibold uppercase tracking-wider text-champagne">{q.category}</span>
                    <span className="rounded-full border border-white/10 px-3 py-1 text-[.68rem] uppercase tracking-wider text-white/45">{q.points} pts</span>
                  </div>
                  <h2 className="mt-4 font-display text-[2rem] leading-tight text-ivory">{q.prompt}</h2>
                </div>
                {q.caseStudy && <p className="rounded-2xl border border-white/10 bg-white/[.03] p-4 text-sm italic leading-6 text-white/60">{q.caseStudy}</p>}
                <p className="text-[.93rem] leading-7 text-white/75">{q.description}</p>
                {isDebug && <p className="rounded-2xl border border-amber-400/25 bg-amber-400/[.07] p-4 text-sm leading-6 text-amber-100/90">Fix the bug in the starter code. Your function is called automatically with the input and its return value is printed — you don't need to read input yourself.</p>}

                {q.inputFormat && <Block label="Input">{q.inputFormat}</Block>}
                {q.outputFormat && <Block label="Output">{q.outputFormat}</Block>}
                {!!q.constraints?.length && (
                  <div>
                    <Label>Constraints</Label>
                    <ul className="mt-2 space-y-1.5">
                      {q.constraints.map((c) => <li key={c} className="font-mono text-[.8rem] text-white/65">• {c}</li>)}
                    </ul>
                  </div>
                )}
                {!!q.examples?.length && (
                  <div className="space-y-4">
                    <Label>Examples</Label>
                    {q.examples.map((ex, i) => (
                      <div key={i} className="overflow-hidden rounded-2xl border border-white/10 bg-[#090b10]">
                        <div className="grid sm:grid-cols-2">
                          <Pane title="Input" text={ex.input} onUse={() => { setStdin(ex.input); setConsoleTab('input'); }} />
                          <Pane title="Output" text={ex.output} border />
                        </div>
                        {ex.explanation && <p className="border-t border-white/10 px-4 py-3 text-[.8rem] leading-6 text-white/50">{ex.explanation}</p>}
                      </div>
                    ))}
                  </div>
                )}
                <p className="rounded-2xl border border-white/10 bg-white/[.03] p-4 text-[.8rem] leading-6 text-white/55">
                  <span className="text-ivory">{q.visibleTestCases || q.examples?.length || 0} public</span> test cases show their input and expected output. <span className="text-ivory">{q.hiddenTestCases ? `${q.hiddenTestCases} hidden` : 'Additional hidden'}</span> cases only report pass or fail. Your score is the share of all cases you pass.
                </p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                  {(chat[q.id] ?? []).length === 0 && (
                    <div className="rounded-2xl border border-white/10 bg-white/[.03] p-5 text-sm leading-6 text-white/55">
                      Ask about algorithms, complexity, edge cases or why your code fails. The assistant guides you but won't write the solution. Each question and answer uses credits from your {creditLimit}-credit budget.
                    </div>
                  )}
                  {(chat[q.id] ?? []).map((m, i) => (
                    <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : ''}`}>
                      <div className={`max-w-[92%] rounded-2xl px-4 py-3 ${m.role === 'user' ? 'bg-champagne/15 text-ivory' : 'border border-white/10 bg-white/[.04]'}`}>
                        {m.role === 'user' ? <p className="text-[.88rem] leading-6">{m.content}</p> : <Formatted text={m.content} />}
                      </div>
                    </div>
                  ))}
                  {asking && <div className="flex items-center gap-2 text-sm text-white/45"><Loader2 className="h-4 w-4 animate-spin" /> Thinking…</div>}
                  <div ref={chatEnd} />
                </div>
                <div className="border-t border-white/10 p-4">
                  <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className={`h-full rounded-full transition-all ${used / creditLimit > 0.85 ? 'bg-red-400' : 'bg-gradient-to-r from-champagne-deep to-champagne-light'}`} style={{ width: `${Math.min(100, (used / creditLimit) * 100)}%` }} />
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value.slice(0, 1200))}
                      onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void ask())}
                      placeholder={used >= creditLimit ? 'No credits left' : 'Ask for a hint, an edge case, a complexity check…'}
                      disabled={used >= creditLimit}
                      className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/[.04] px-5 py-3 text-sm text-ivory outline-none placeholder:text-white/30 focus:border-champagne/60"
                    />
                    <button onClick={() => void ask()} disabled={asking || !prompt.trim() || used >= creditLimit} className="lx-btn-gold grid h-11 w-11 place-items-center rounded-full disabled:opacity-40" aria-label="Send">
                      <Send className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="mt-2 text-[.7rem] text-white/35">{used} / {creditLimit} credits used · your final answer must be your own code</p>
                </div>
              </div>
            )}
          </section>

          {/* ------------------------------------------------ right: editor + console */}
          <section className="flex min-w-0 flex-col gap-4">
            <div className="hirex-card overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
                <div className="relative">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as Lang)}
                    aria-label="Language"
                    className="appearance-none rounded-full border border-white/10 bg-white/[.05] py-2 pl-4 pr-9 text-sm text-ivory outline-none focus:border-champagne/60"
                  >
                    {langs.map((l) => <option key={l} value={l} className="bg-ink-900">{l}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
                </div>
                <button onClick={reset} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[.8rem] text-white/55 hover:bg-white/[.06] hover:text-ivory"><RotateCcw className="h-3.5 w-3.5" /> Reset</button>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <button onClick={run} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-50">
                    {busy === 'run' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Run
                  </button>
                  <button onClick={runSamples} disabled={!!busy} className="lx-btn-glass inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-50">
                    {busy === 'samples' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Run samples
                  </button>
                  <button onClick={submitOne} disabled={!!busy} className="lx-btn-gold inline-flex h-10 items-center gap-2 rounded-full px-5 text-[.82rem] disabled:opacity-50">
                    {busy === 'submit' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Submit solution
                  </button>
                </div>
              </div>
              <CodeMirror
                value={code}
                onChange={setCode}
                extensions={[LANG_EXT[language], recordEdits]}
                theme={luxeTheme}
                height="440px"
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: true, autocompletion: true, bracketMatching: true, closeBrackets: true, indentOnInput: true }}
                style={{ fontSize: 14 }}
                aria-label={`Solution in ${language}`}
              />
              <div className="flex items-center justify-between border-t border-white/10 px-4 py-2 text-[.7rem] text-white/35">
                <span>{code.split('\n').length} lines · {language} · <span title="Typing, pasting and deleting in this editor are recorded so a reviewer can replay how your code was written.">edits are recorded for review</span></span>
                <span>{judgedHere ? (dirty ? 'Edited since last submission' : `Submitted · ${judgedHere.passed}/${judgedHere.total} tests`) : 'Not submitted yet'}</span>
              </div>
            </div>

            {/* console */}
            <div className="hirex-card overflow-hidden">
              <div className="flex items-center gap-1 border-b border-white/10 px-3 pt-2">
                {(['input', 'output', 'tests'] as const).map((tab) => (
                  <button key={tab} onClick={() => setConsoleTab(tab)} className={`relative px-4 py-2.5 text-[.8rem] font-medium capitalize transition ${consoleTab === tab ? 'text-champagne-light' : 'text-white/50 hover:text-ivory'}`}>
                    {tab === 'tests' ? 'Test results' : tab === 'input' ? 'Custom input' : 'Output'}
                    {consoleTab === tab && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded bg-champagne" />}
                  </button>
                ))}
                {shownTests && <span className={`ml-auto mr-2 rounded-full px-3 py-1 text-[.7rem] font-semibold ${shownTests.fraction === 1 ? 'bg-emerald-400/15 text-emerald-300' : 'bg-red-400/10 text-red-300'}`}>{shownTests.passed}/{shownTests.total} passed{shownTests.total - shownTests.passed > 0 ? ` · ${shownTests.total - shownTests.passed} failed` : ''}</span>}
              </div>

              <div className="min-h-[170px] p-4">
                {notice && <p role="alert" className="mb-3 rounded-xl border border-amber-400/25 bg-amber-400/[.07] px-4 py-2.5 text-sm text-amber-100/90">{notice}</p>}

                {consoleTab === 'input' && (
                  <textarea
                    value={stdin}
                    onChange={(e) => setStdin(e.target.value)}
                    spellCheck={false}
                    placeholder="Type the input your program should read…"
                    className="h-[150px] w-full resize-none rounded-xl border border-white/10 bg-[#090b10] p-3 font-mono text-[.82rem] text-ivory outline-none focus:border-champagne/50"
                  />
                )}

                {consoleTab === 'output' && (
                  busy === 'run' ? <Spinner label="Running…" /> :
                  !runResult ? <Empty>Press Run to execute your code with the custom input.</Empty> : (
                    <div className="space-y-3 font-mono text-[.82rem]">
                      <div className="flex items-center gap-3 font-sans text-xs">
                        <span className={`rounded-full px-3 py-1 font-semibold ${runResult.ok ? 'bg-emerald-400/15 text-emerald-300' : 'bg-red-400/15 text-red-300'}`}>{runResult.status}</span>
                        {runResult.timeMs !== null && <span className="text-white/40">{runResult.timeMs} ms</span>}
                      </div>
                      {runResult.compile && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-red-500/[.08] p-3 text-red-200">{runResult.compile}</pre>}
                      {runResult.stderr && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-red-500/[.08] p-3 text-red-200">{runResult.stderr}</pre>}
                      {runResult.stdout && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-[#090b10] p-3 text-ivory">{runResult.stdout}</pre>}
                      {!runResult.stdout && !runResult.stderr && !runResult.compile && <Empty>No output.</Empty>}
                    </div>
                  )
                )}

                {consoleTab === 'tests' && (
                  busy === 'submit' || busy === 'samples' ? <Spinner label={busy === 'submit' ? 'Judging against public and hidden tests — the first run can take up to 30 seconds…' : 'Running the public tests…'} /> :
                  !shownTests ? <Empty>Use “Run samples” to check the public tests, or “Submit solution” to judge against public and hidden tests.</Empty> : (() => {
                    const pub = shownTests.results.filter((r) => !r.hidden);
                    const hid = shownTests.results.filter((r) => r.hidden);
                    const pubPassed = pub.filter((r) => r.passed).length;
                    const hidPassed = hid.filter((r) => r.passed).length;
                    const hiddenRun = hid.length > 0;
                    const renderCase = (r: CaseResult) => {
                      const k = `${q.id}:${r.name}`;
                      const expandable = !r.hidden && r.input !== undefined;
                      return (
                        <li key={r.name} className="overflow-hidden rounded-xl border border-white/10 bg-white/[.03]">
                          <button onClick={() => expandable && setOpen((o) => ({ ...o, [k]: !o[k] }))} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm ${expandable ? '' : 'cursor-default'}`}>
                            {r.passed ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <XCircle className="h-4 w-4 shrink-0 text-red-400" />}
                            <span className="text-ivory">{r.name}</span>
                            <span className={`text-xs ${r.passed ? 'text-emerald-300/80' : 'text-red-300/80'}`}>{r.status}</span>
                            {r.hidden && <Lock className="h-3 w-3 text-white/30" />}
                            {r.timeMs !== null && <span className="ml-auto text-xs text-white/35">{r.timeMs} ms</span>}
                            {expandable && <ChevronDown className={`h-4 w-4 text-white/35 transition ${open[k] ? 'rotate-180' : ''}`} />}
                          </button>
                          {open[k] && expandable && (
                            <div className="grid gap-px border-t border-white/10 bg-white/10 font-mono text-[.78rem] sm:grid-cols-3">
                              <Cell title="Input" text={r.input ?? ''} />
                              <Cell title="Expected" text={r.expected ?? ''} />
                              <Cell title="Your output" text={r.error ? r.error : r.actual ?? ''} bad={!r.passed} />
                            </div>
                          )}
                        </li>
                      );
                    };
                    return (
                      <div className="space-y-5">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Stat label="Public tests" passed={pubPassed} total={pub.length} />
                          {hiddenRun ? <Stat label="Hidden tests" passed={hidPassed} total={hid.length} /> : <Stat label="Hidden tests" pending={`${q.hiddenTestCases || 'More'} run on submit`} />}
                          <Stat label="Overall" passed={pubPassed + hidPassed} total={pub.length + hid.length} strong />
                        </div>
                        <div>
                          <p className="mb-2 flex items-center gap-2 text-[.68rem] font-semibold uppercase tracking-[.2em] text-champagne/90">Public test cases <span className="text-white/35 normal-case tracking-normal">· inputs and expected outputs are visible</span></p>
                          <ul className="space-y-2">{pub.map(renderCase)}</ul>
                        </div>
                        {hiddenRun && (
                          <div>
                            <p className="mb-2 flex items-center gap-2 text-[.68rem] font-semibold uppercase tracking-[.2em] text-champagne/90">Hidden test cases <span className="text-white/35 normal-case tracking-normal">· only pass or fail is shown</span></p>
                            <ul className="space-y-2">{hid.map(renderCase)}</ul>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ small pieces */
function Stat({ label, passed, total, pending, strong }: { label: string; passed?: number; total?: number; pending?: string; strong?: boolean }) {
  const failed = (total ?? 0) - (passed ?? 0);
  const all = total !== undefined && total > 0 && failed === 0;
  return (
    <div className={`rounded-2xl border p-4 ${strong ? 'border-champagne/30 bg-champagne/[.06]' : 'border-white/10 bg-white/[.03]'}`}>
      <p className="text-[.65rem] font-semibold uppercase tracking-[.18em] text-white/45">{label}</p>
      {pending ? (
        <p className="mt-3 text-sm text-white/45">{pending}</p>
      ) : (
        <>
          <p className="mt-2 flex items-baseline gap-2">
            <span className={`font-display text-3xl leading-none ${all ? 'text-emerald-300' : 'text-ivory'}`}>{passed}<span className="text-lg text-white/35">/{total}</span></span>
            <span className="text-xs text-white/45">passed</span>
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full transition-all duration-700 ${all ? 'bg-emerald-400' : 'bg-gradient-to-r from-champagne-deep to-champagne-light'}`} style={{ width: `${total ? ((passed ?? 0) / total) * 100 : 0}%` }} /></div>
          <p className={`mt-2 text-xs ${failed > 0 ? 'text-red-300' : 'text-white/35'}`}>{failed > 0 ? `${failed} failed` : total ? 'none failed' : '—'}</p>
        </>
      )}
    </div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => <p className="text-[.68rem] font-semibold uppercase tracking-[.2em] text-champagne/90">{children}</p>;
const Block = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><Label>{label}</Label><p className="mt-2 text-[.9rem] leading-7 text-white/65">{children}</p></div>
);
const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-8 text-center text-sm text-white/35">{children}</p>;
const Spinner = ({ label }: { label: string }) => <div className="flex items-center justify-center gap-3 py-10 text-sm text-white/55"><Loader2 className="h-5 w-5 animate-spin text-champagne" /> {label}</div>;

function Pane({ title, text, onUse, border }: { title: string; text: string; onUse?: () => void; border?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`p-4 ${border ? 'border-t border-white/10 sm:border-l sm:border-t-0' : ''}`}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[.65rem] font-semibold uppercase tracking-[.18em] text-white/40">{title}</span>
        <span className="flex gap-1">
          {onUse && <button onClick={onUse} className="rounded-full px-2 py-0.5 text-[.68rem] text-champagne hover:bg-champagne/10">Use as input</button>}
          <button
            onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
            className="rounded-full p-1 text-white/40 hover:text-ivory"
            aria-label={`Copy ${title}`}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </span>
      </div>
      <pre className="whitespace-pre-wrap font-mono text-[.82rem] leading-6 text-ivory">{text}</pre>
    </div>
  );
}

function Cell({ title, text, bad }: { title: string; text: string; bad?: boolean }) {
  return (
    <div className="bg-[#0b0d12] p-3">
      <p className="mb-1 text-[.62rem] font-semibold uppercase tracking-widest text-white/35">{title}</p>
      <pre className={`max-h-40 overflow-auto whitespace-pre-wrap ${bad ? 'text-red-200' : 'text-ivory'}`}>{text || '—'}</pre>
    </div>
  );
}

export default CodeWorkspace;
