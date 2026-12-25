import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, FileText, Keyboard, Loader2, Mic, MicOff, PhoneOff, RotateCcw, Send, SkipForward, Sparkles, Upload } from 'lucide-react';
import { ApiError, apiPost } from '@/lib/api';
import { pdfToText } from '@/lib/pdfText';
import type { QuestionBankRow } from '@/lib/examRounds';
import AvaAvatar from './interview/AvaAvatar';
import InterviewIDE, { STARTER, type InterviewLang, type InterviewProblem } from './interview/InterviewIDE';
import { toBase64, useVoice, type Recording } from './interview/useVoice';

interface TechnicalInterviewViewProps {
  sessionId: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onQuestionsUpdate: (questions: QuestionBankRow[]) => void;
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string>; questionScores?: Record<string, number> }) => void;
  /** The proctoring camera, shown as the candidate's own tile. */
  cameraStream?: MediaStream | null;
  /** Leave without starting (setup screen only). */
  onExit?: () => void;
}

function SelfView({ stream, level, listening }: { stream?: MediaStream | null; level: number; listening: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className={`relative m-3 aspect-[16/9] overflow-hidden rounded-2xl border bg-black transition-colors ${listening ? 'border-volt/70' : 'border-white/10'}`}>
      {stream ? <video ref={ref} autoPlay muted playsInline className="h-full w-full scale-x-[-1] object-cover" /> : <div className="grid h-full place-items-center text-sm text-white/40">Camera</div>}
      <div className="absolute inset-x-2 bottom-2 flex items-center justify-between rounded-full bg-black/60 px-3 py-1 backdrop-blur">
        <span className="text-xs text-ivory">You</span>
        <span className="flex h-3 items-end gap-[2px]">
          {[0.6, 1, 0.75, 0.9].map((k, i) => <span key={i} className={`w-[3px] rounded-full ${listening ? 'bg-volt' : 'bg-white/30'}`} style={{ height: `${listening ? Math.max(20, Math.min(100, level * 160 * k)) : 20}%` }} />)}
        </span>
      </div>
    </div>
  );
}

interface CvProfile {
  name?: string;
  headline?: string;
  yearsExperience?: number;
  skills?: string[];
  education?: string;
  projects?: Array<{ name: string; tech?: string[]; summary?: string }>;
}

type IQ = QuestionBankRow & { stage: string; mode: 'voice' | 'code'; ack: string; problem: InterviewProblem | null };
interface Stage { key: string; label: string; mode: string }
interface Msg { id: string; from: 'ava' | 'you'; text: string; code?: boolean }
type Phase = 'setup' | 'starting' | 'asking' | 'answering' | 'processing' | 'closing' | 'done';

const STAGE_MINUTES: Record<string, string> = { intro: '2', resume: '4', tech: '2', dsa: '6', oop: '1', dbms: '2', cs: '1', hr: '2' };
const PLAN_PREVIEW = [
  ['intro', 'Introduction', 'Tell me about yourself'],
  ['resume', 'Resume project', '"I saw on your resume…" + follow-up'],
  ['tech', 'Tech project', 'A project in one of your technologies'],
  ['dsa', 'DSA · code', 'Write it in the built-in editor'],
  ['oop', 'OOP', 'Core object-oriented concepts'],
  ['dbms', 'DBMS', 'Indexes, transactions, SQL'],
  ['cs', 'CS fundamentals', 'OS and networking'],
  ['hr', 'HR', 'Teamwork, growth, closing'],
] as const;

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
/** Ava in a framed portrait card that always fits the screen, with a ring that reacts to her voice. */
function AvaPortrait({ energy, mode, size = 'stage', children }: { energy: React.ComponentProps<typeof AvaAvatar>['energy']; mode: React.ComponentProps<typeof AvaAvatar>['mode']; size?: 'stage' | 'setup'; children?: React.ReactNode }) {
  const ring = mode === 'speaking' ? 'ring-volt/70 shadow-[0_0_60px_-8px_rgba(200,255,46,.45)]' : mode === 'listening' ? 'ring-signal-blue/60 shadow-[0_0_50px_-10px_rgba(80,160,255,.4)]' : mode === 'thinking' ? 'ring-white/25' : 'ring-white/10';
  return (
    <div className={`relative mx-auto aspect-[4/5] shrink-0 ${size === 'stage' ? 'h-[clamp(200px,42vh,400px)]' : 'w-full max-w-[300px]'}`}>
      {mode === 'speaking' && <span className="pointer-events-none absolute -inset-3 animate-pulse rounded-[2rem] bg-volt/[.06] blur-xl" />}
      <div className={`relative h-full w-full overflow-hidden rounded-[1.6rem] bg-ink-900 ring-2 transition-all duration-500 ${ring}`}>
        <AvaAvatar energy={energy} mode={mode} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pb-3 pt-10">
          <div>
            <p className="text-[.95rem] font-semibold leading-none text-ivory">Ava</p>
            <p className="sx-mono mt-1 text-[.55rem] uppercase tracking-[.16em] text-white/55">Hirex AI interviewer</p>
          </div>
          <span className="flex h-4 items-end gap-[3px]" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`w-[3px] rounded-full ${mode === 'speaking' ? 'animate-pulse bg-volt' : 'bg-white/25'}`} style={{ height: mode === 'speaking' ? `${[60, 100, 75, 45][i]}%` : '30%', animationDelay: `${i * 120}ms` }} />
            ))}
          </span>
        </div>
      </div>
      {children}
    </div>
  );
}

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function Waveform({ level, active, bars = 28 }: { level: number; active: boolean; bars?: number }) {
  return (
    <div className="flex h-10 items-center gap-[3px]" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => {
        const shape = 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + level * 9));
        const h = active ? Math.max(0.08, Math.min(1, level * 1.6 * shape + 0.06)) : 0.08;
        return <span key={i} className={`w-[3px] rounded-full transition-[height] duration-100 ${active ? 'bg-volt' : 'bg-white/20'}`} style={{ height: `${h * 100}%` }} />;
      })}
    </div>
  );
}

const TechnicalInterviewView = ({ sessionId, onQuestionsUpdate, onSubmit, cameraStream, onExit }: TechnicalInterviewViewProps) => {
  const voice = useVoice(sessionId);
  const { speak, stopSpeaking, listen, stopListening } = voice;

  /* setup */
  const [cvName, setCvName] = useState('');
  const [profile, setProfile] = useState<CvProfile | null>(null);
  const [aiParsed, setAiParsed] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [cvError, setCvError] = useState('');
  const [micOk, setMicOk] = useState<boolean | null>(null);
  const [micTesting, setMicTesting] = useState(false);

  /* live interview */
  const [phase, setPhase] = useState<Phase>('setup');
  const [stages, setStages] = useState<Stage[]>([]);
  const [q, setQ] = useState<IQ | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [caption, setCaption] = useState('');
  const [timeLeft, setTimeLeft] = useState(20 * 60);
  const [autoListen, setAutoListen] = useState(true);
  const [typeMode, setTypeMode] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [lang, setLang] = useState<InterviewLang>('Python');
  const [code, setCode] = useState(STARTER.Python);
  const [explain, setExplain] = useState<Recording | null>(null);
  const [recordingExplain, setRecordingExplain] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const qRef = useRef<IQ | null>(null);
  const questionsRef = useRef<IQ[]>([]);
  const answersRef = useRef<Record<string, string>>({});
  const endsAtRef = useRef(0);
  const skewRef = useRef(0);
  const phaseRef = useRef<Phase>('setup');
  const prefs = useRef({ autoListen: true, typeMode: false });
  prefs.current = { autoListen, typeMode };
  const codeRef = useRef({ code, lang });
  codeRef.current = { code, lang };
  const logRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef(false);
  const cancelListening = () => { discardRef.current = true; stopListening(); };
  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const pushMsg = (m: Omit<Msg, 'id'>) => setMessages((list) => [...list, { ...m, id: `${Date.now()}-${list.length}` }]);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [messages]);

  /* ------------------------------------------------------------ CV + mic check */
  const uploadCv = async (file: File) => {
    setCvError('');
    // the request body is base64 (+33%) and Vercel caps bodies at 4.5 MB, so 3 MB is the real ceiling
    if (file.size > 3 * 1024 * 1024) return setCvError('That file is larger than 3 MB. Export a smaller PDF (most CVs are under 500 KB) or upload DOCX.');
    if (file.size === 0) return setCvError('That file is empty. Choose your CV again.');
    const name = file.name.toLowerCase();
    if (name.endsWith('.doc')) return setCvError('Old .doc files are not supported. Save the CV as .docx or PDF.');
    setParsing(true);
    try {
      const buf = await file.arrayBuffer();
      const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
      const isPdf = head === '%PDF-' || file.type === 'application/pdf' || name.endsWith('.pdf');
      const isDocx = !isPdf && (name.endsWith('.docx') || file.type.includes('wordprocessingml'));
      if (!isPdf && !isDocx && !/\.(txt|md)$/.test(name) && !file.type.startsWith('text/')) {
        setParsing(false);
        return setCvError('Upload the CV as PDF, DOCX or TXT.');
      }
      // A PDF is also read here in the browser: the server uses this text if its own PDF reader fails.
      let pdfText = '';
      if (isPdf) {
        try {
          pdfText = await pdfToText(buf);
        } catch {
          pdfText = '';
        }
      }
      const body = isPdf || isDocx
        ? {
            fileName: isPdf && !name.endsWith('.pdf') ? `${file.name}.pdf` : file.name,
            fileBase64: toBase64(buf),
            contentType: isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            ...(pdfText ? { clientText: pdfText } : {}),
          }
        : { fileName: file.name, text: await file.text() };
      const r = await apiPost<{ keywords: string[]; profile: CvProfile | null; aiGenerated: boolean }>(`/api/exam/sessions/${sessionId}/cv`, body);
      setCvName(file.name);
      setProfile(r.profile ?? { skills: r.keywords });
      setAiParsed(r.aiGenerated);
    } catch (e) {
      setCvError(errText(e, 'Unable to read the CV. Try again, or upload it as DOCX.'));
    } finally {
      setParsing(false);
    }
  };

  const testMic = async () => {
    setMicTesting(true);
    try {
      const t = window.setTimeout(() => stopListening(), 3500);
      const rec = await listen({ autoStop: false });
      window.clearTimeout(t);
      setMicOk(rec.heardSpeech);
    } catch {
      setMicOk(false);
    } finally {
      setMicTesting(false);
    }
  };

  /* ------------------------------------------------------------ the conversation loop */
  const finish = useCallback(() => {
    stopListening();
    stopSpeaking();
    setPhaseBoth('done');
    onQuestionsUpdate(questionsRef.current);
    setFinishing(true);
  }, [onQuestionsUpdate, stopListening, stopSpeaking]);

  // submit once the latest question list has reached the parent
  useEffect(() => {
    if (!finishing) return;
    onSubmit({ score: 0, pct: 0, answers: answersRef.current, questionScores: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishing]);

  const ask = async (question: IQ) => {
    qRef.current = question;
    setQ(question);
    setExplain(null);
    setTyped('');
    setError('');
    if (question.mode === 'code') {
      setLang('Python');
      setCode(STARTER.Python);
    }
    const text = [question.ack, question.prompt].filter(Boolean).join(' ');
    setCaption(text);
    pushMsg({ from: 'ava', text });
    setPhaseBoth('asking');
    await speak(text);
    if (phaseRef.current !== 'asking' || qRef.current?.id !== question.id) return;
    setPhaseBoth('answering');
    if (question.mode === 'voice' && prefs.current.autoListen && !prefs.current.typeMode) void answerByVoice(true);
  };

  const submitAnswer = async (input: { recording?: Recording | null; text?: string }) => {
    const question = qRef.current;
    if (!question) return;
    setPhaseBoth('processing');
    setError('');
    try {
      const body: Record<string, unknown> = { questionId: question.id, transcript: input.text ?? '' };
      if (input.recording) {
        body.mediaBase64 = toBase64(await input.recording.blob.arrayBuffer());
        body.contentType = input.recording.mimeType;
        body.seconds = Math.round(input.recording.seconds * 10) / 10;
      }
      if (question.mode === 'code') {
        body.code = codeRef.current.code;
        body.language = codeRef.current.lang;
      }
      const r = await apiPost<{ transcript: string; answerText: string; next: IQ | null; closing: string | null; endsAt: string; serverNow: string }>(
        `/api/exam/sessions/${sessionId}/interview/answer`,
        body,
      );
      answersRef.current[question.id] = r.answerText;
      const said = r.transcript || input.text || '';
      if (said) pushMsg({ from: 'you', text: said });
      if (question.mode === 'code') pushMsg({ from: 'you', text: `Submitted ${codeRef.current.lang} solution`, code: true });
      if (!said && question.mode === 'voice') pushMsg({ from: 'you', text: '(no answer)' });
      if (r.next) {
        questionsRef.current = [...questionsRef.current, r.next];
        onQuestionsUpdate(questionsRef.current);
        await ask(r.next);
      } else {
        setPhaseBoth('closing');
        const closing = r.closing ?? 'Thank you, that is the end of the interview.';
        setCaption(closing);
        pushMsg({ from: 'ava', text: closing });
        await speak(closing);
        finish();
      }
    } catch (e) {
      setError(errText(e, 'Could not send your answer. Try again.'));
      setPhaseBoth('answering');
    }
  };

  const answerByVoice = async (auto: boolean) => {
    setError('');
    try {
      discardRef.current = false;
      const rec = await listen({ autoStop: auto });
      if (discardRef.current) { discardRef.current = false; return; }
      if (phaseRef.current !== 'answering') return;
      if (!rec.heardSpeech && rec.seconds < 2) {
        setError("I didn't catch anything. Press the mic and answer when you're ready.");
        return;
      }
      await submitAnswer({ recording: rec });
    } catch (e) {
      setError(errText(e, 'Microphone unavailable.'));
      setTypeMode(true);
    }
  };

  const recordExplanation = async () => {
    if (recordingExplain) return stopListening();
    setRecordingExplain(true);
    try {
      setExplain(await listen({ autoStop: false }));
    } catch (e) {
      setError(errText(e, 'Microphone unavailable.'));
    } finally {
      setRecordingExplain(false);
    }
  };

  const begin = async () => {
    setPhaseBoth('starting');
    setError('');
    try {
      const r = await apiPost<{ question: IQ; questions: IQ[]; history: Array<{ stage: string; prompt: string; answer: string }>; stages: Stage[]; endsAt: string; serverNow: string; resumed: boolean }>(
        `/api/exam/sessions/${sessionId}/interview/start`,
        {},
      );
      skewRef.current = new Date(r.serverNow).getTime() - Date.now();
      endsAtRef.current = new Date(r.endsAt).getTime();
      setStages(r.stages);
      questionsRef.current = r.questions;
      onQuestionsUpdate(r.questions);
      if (r.history.length) {
        setMessages(r.history.flatMap((h, i) => [
          { id: `h${i}a`, from: 'ava' as const, text: h.prompt },
          { id: `h${i}b`, from: 'you' as const, text: h.answer || '(no answer)' },
        ]));
      }
      await ask(r.question);
    } catch (e) {
      // the interview already ran (for example, the page reloaded after its last answer): submit it as it stands
      if (e instanceof ApiError && e.code === 'interview_finished') {
        finish();
        return;
      }
      setError(errText(e, 'Could not start the interview.'));
      setPhaseBoth('setup');
    }
  };

  // countdown from the server's deadline
  useEffect(() => {
    if (phase === 'setup' || phase === 'starting' || phase === 'done') return;
    const id = window.setInterval(() => {
      const left = Math.round((endsAtRef.current - (Date.now() + skewRef.current)) / 1000);
      setTimeLeft(left);
      if (left <= 0 && phaseRef.current !== 'closing' && phaseRef.current !== 'done') {
        window.clearInterval(id);
        setPhaseBoth('closing');
        stopListening();
        const line = "We're out of time — thank you. The recruiter will review your interview.";
        setCaption(line);
        pushMsg({ from: 'ava', text: line });
        void speak(line).then(finish);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, finish, speak, stopListening]);

  const endEarly = () => {
    if (!window.confirm('End the interview now? Unanswered questions will score zero.')) return;
    finish();
  };

  /* ================================================================== SETUP */
  if (phase === 'setup' || phase === 'starting') {
    return (
      <div className="hirex-app-shell min-h-screen px-5 py-10 sm:px-8">
        <div className="mx-auto grid max-w-6xl items-start gap-8 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
          {/* Ava */}
          <div className="relative overflow-hidden rounded-[1.8rem] border border-white/10 bg-gradient-to-b from-ink-900 to-ink-950 p-6 lg:sticky lg:top-10">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(200,255,46,.08),transparent_60%)]" />
            <div className="relative mb-5 flex items-center justify-between">
              <span className="text-lg font-bold tracking-[-0.03em] text-ivory">Hire<span className="text-volt">x</span></span>
              <span className="sx-mono rounded-full border border-white/10 px-2.5 py-1 text-[.55rem] uppercase tracking-[.16em] text-white/50">Voice interview</span>
            </div>
            <AvaPortrait energy={voice.energy} mode={voice.speaking ? 'speaking' : 'idle'} size="setup" />
            <div className="relative mt-6 text-center">
              <p className="sx-eyebrow text-volt">Your interviewer</p>
              <p className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-ivory">Meet <em>Ava.</em></p>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-white/60">She reads your CV, asks one question at a time out loud, listens to your spoken answers and follows up on what you say.</p>
              <button
                onClick={() => (voice.speaking ? stopSpeaking() : speak(`Hi${profile?.name ? ` ${profile.name.split(' ')[0]}` : ''}, I'm Ava. When you're ready, we'll start with a quick introduction, then go through your projects, a coding problem and some core computer science questions.`))}
                className="lx-btn-glass mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs"
              >
                {voice.speaking ? <MicOff className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />} {voice.speaking ? 'Stop' : 'Hear Ava'}
              </button>
            </div>
          </div>

          {/* steps */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <p className="sx-eyebrow text-volt">Technical interview · 20 minutes</p>
              {onExit && <button onClick={onExit} className="text-xs text-white/45 underline-offset-4 hover:text-ivory hover:underline">Leave for now</button>}
            </div>
            <h1 className="mt-3 text-[clamp(2.4rem,5vw,4.2rem)] font-semibold leading-[.95] tracking-[-0.045em] text-ivory">A real interview, <em>out loud.</em></h1>
            <p className="mt-4 max-w-xl text-white/55">Upload your CV, check your mic, then talk. Each answer shapes the next question.</p>

            {/* 1 CV */}
            <section className="mt-8 rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6">
              <div className="flex items-center gap-3"><span className="sx-mono text-xs text-volt">01</span><h2 className="text-lg font-semibold text-ivory">Your CV</h2>{cvName && <Check className="ml-auto h-4 w-4 text-volt" />}</div>
              <label className={`mt-4 flex cursor-pointer items-center gap-4 rounded-2xl border border-dashed px-5 py-5 transition ${parsing ? 'border-volt/50 bg-volt/[.05]' : 'border-white/15 hover:border-volt/50 hover:bg-white/[.03]'}`}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[.04]">
                  {parsing ? <Loader2 className="h-5 w-5 animate-spin text-volt" /> : <Upload className="h-5 w-5 text-volt" />}
                </span>
                <span>
                  <span className="block text-sm font-medium text-ivory">{parsing ? 'Reading your CV…' : cvName ? `${cvName} · upload a different file` : 'Upload your CV'}</span>
                  <span className="block text-xs text-white/45">PDF, DOCX or TXT · up to 3 MB</span>
                </span>
                <input type="file" className="sr-only" disabled={parsing} accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadCv(f); }} />
              </label>
              {cvError && <p role="alert" className="mt-3 text-sm text-signal-red">{cvError}</p>}
              {profile && !parsing && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[.02] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-ivory">{profile.name || cvName}</p>
                    {profile.headline && <p className="text-sm text-white/50">· {profile.headline}</p>}
                    {aiParsed && <span className="sx-mono ml-auto rounded-full border border-volt/30 bg-volt/10 px-2 py-0.5 text-[.58rem] uppercase tracking-[.14em] text-volt">gpt-oss-120b</span>}
                  </div>
                  {!!profile.projects?.length && <p className="mt-2 text-sm text-white/60"><FileText className="mr-1.5 inline h-3.5 w-3.5 text-volt" />Projects: {profile.projects.slice(0, 4).map((p) => p.name).join(' · ')}</p>}
                  {!!profile.skills?.length && (
                    <div className="mt-3 flex flex-wrap gap-1.5">{profile.skills.slice(0, 14).map((s) => <span key={s} className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-white/65">{s}</span>)}</div>
                  )}
                </div>
              )}
            </section>

            {/* 2 mic */}
            <section className="mt-4 rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6">
              <div className="flex items-center gap-3"><span className="sx-mono text-xs text-volt">02</span><h2 className="text-lg font-semibold text-ivory">Microphone</h2>{micOk && <Check className="ml-auto h-4 w-4 text-volt" />}</div>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <button onClick={testMic} disabled={micTesting} className="lx-btn-glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm disabled:opacity-60">
                  <Mic className="h-4 w-4" />{micTesting ? 'Say something…' : 'Test microphone'}
                </button>
                <Waveform level={voice.level} active={micTesting} bars={22} />
                {micOk === true && <span className="text-sm text-volt">Sounds good</span>}
                {micOk === false && <span className="text-sm text-signal-amber">No voice detected — check your mic, or type your answers.</span>}
              </div>
            </section>

            {/* 3 plan */}
            <section className="mt-4 rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6">
              <div className="flex items-center gap-3"><span className="sx-mono text-xs text-volt">03</span><h2 className="text-lg font-semibold text-ivory">What to expect</h2></div>
              <ol className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {PLAN_PREVIEW.map(([key, label, hint], i) => (
                  <li key={key} className="flex gap-3">
                    <span className="sx-mono w-5 pt-0.5 text-[.68rem] text-white/30">{String(i + 1).padStart(2, '0')}</span>
                    <span>
                      <span className="block text-sm text-ivory">{label} <span className="sx-mono text-[.62rem] text-white/35">~{STAGE_MINUTES[key]}m</span></span>
                      <span className="block text-xs text-white/45">{hint}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            {error && <p role="alert" className="mt-4 text-sm text-signal-red">{error}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <button onClick={begin} disabled={parsing || phase === 'starting' || !cvName} className="lx-btn-gold inline-flex h-12 items-center gap-2 rounded-full px-8 text-[.95rem]">
                <span className="relative inline-flex items-center gap-2">{phase === 'starting' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Start interview <ArrowRight className="h-4 w-4" /></span>
              </button>
              {!cvName && (
                <button onClick={begin} disabled={parsing || phase === 'starting'} className="text-sm text-white/45 underline-offset-4 hover:text-ivory hover:underline">
                  Continue without a CV
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ================================================================== LIVE */
  const stageIdx = stages.findIndex((s) => s.key === q?.stage);
  const avatarMode = voice.speaking ? 'speaking' : phase === 'processing' ? 'thinking' : voice.listening ? 'listening' : 'idle';
  const coding = q?.mode === 'code' && phase !== 'closing' && phase !== 'done';
  const lowTime = timeLeft <= 180;
  const status =
    phase === 'asking' ? 'Speaking' : phase === 'processing' ? 'Thinking' : voice.listening ? 'Listening' : phase === 'closing' ? 'Wrapping up' : phase === 'done' ? 'Finished' : coding ? 'Waiting for your code' : 'Your turn';
  const spoken = caption.slice(0, voice.speaking ? voice.spokenChars : caption.length);
  const unspoken = voice.speaking ? caption.slice(voice.spokenChars) : '';

  const statusDot = (
    <span className="relative flex h-2 w-2">
      {(voice.speaking || voice.listening) && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-volt opacity-70" />}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${phase === 'processing' ? 'bg-signal-amber' : 'bg-volt'}`} />
    </span>
  );

  const controls = (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <button onClick={() => {
          if (!q) return;
          cancelListening();
          void speak([q.ack, q.prompt].filter(Boolean).join(' ')).then(() => {
            if (phaseRef.current === 'answering' && q.mode === 'voice' && prefs.current.autoListen && !prefs.current.typeMode) void answerByVoice(true);
          });
        }} disabled={phase === 'processing' || voice.speaking} title="Repeat the question" className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-white/70 transition hover:border-white/40 hover:text-ivory disabled:opacity-30">
        <RotateCcw className="h-4 w-4" />
      </button>
      {!coding && !typeMode && (
        <button
          onClick={() => (voice.listening ? stopListening() : answerByVoice(false))}
          disabled={phase !== 'answering'}
          className={`group relative grid h-16 w-16 place-items-center rounded-full transition disabled:opacity-35 ${voice.listening ? 'bg-volt text-ink-950' : 'bg-ivory text-ink-950 hover:bg-volt'}`}
          aria-label={voice.listening ? 'Done answering' : 'Answer by voice'}
        >
          {voice.listening && <span className="absolute inset-0 animate-ping rounded-full bg-volt/40" />}
          {voice.listening ? <Send className="relative h-5 w-5" /> : <Mic className="relative h-6 w-6" />}
        </button>
      )}
      <button onClick={() => { cancelListening(); setTypeMode((v) => !v); }} disabled={coding} title="Type instead" className={`grid h-11 w-11 place-items-center rounded-full border transition disabled:opacity-30 ${typeMode ? 'border-volt bg-volt/10 text-volt' : 'border-white/15 text-white/70 hover:border-white/40 hover:text-ivory'}`}>
        <Keyboard className="h-4 w-4" />
      </button>
      <button onClick={() => { cancelListening(); void submitAnswer({ text: '' }); }} disabled={phase !== 'answering'} title="Skip this question" className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-white/70 transition hover:border-white/40 hover:text-ivory disabled:opacity-30">
        <SkipForward className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div className="hirex-app-shell flex h-screen flex-col overflow-hidden">
      {/* top bar */}
      <header className="flex shrink-0 items-center gap-4 border-b border-white/[.07] px-5 py-3 sm:px-7">
        <div className="flex items-center gap-2.5">
          <span className="text-base font-bold tracking-[-0.03em] text-ivory">Hire<span className="text-volt">x</span></span>
          <span className="h-4 w-px bg-white/15" />
          {statusDot}
          <span className="sx-mono text-[.68rem] uppercase tracking-[.16em] text-white/60">Technical interview</span>
        </div>
        <ol className="mx-auto hidden items-center gap-1 lg:flex" aria-label="Interview stages">
          {stages.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1">
              <span className={`sx-mono rounded-full px-2.5 py-1 text-[.6rem] uppercase tracking-[.12em] transition ${i === stageIdx ? 'bg-volt text-ink-950' : i < stageIdx ? 'text-volt/80' : 'text-white/30'}`}>
                {i < stageIdx && <Check className="mr-1 inline h-2.5 w-2.5" />}{s.label}
              </span>
              {i < stages.length - 1 && <span className={`h-px w-3 ${i < stageIdx ? 'bg-volt/50' : 'bg-white/10'}`} />}
            </li>
          ))}
        </ol>
        <div className="ml-auto flex items-center gap-3 lg:ml-0">
          <span className={`sx-mono rounded-lg border px-3 py-1.5 text-sm tabular-nums ${lowTime ? 'border-signal-amber/40 text-signal-amber' : 'border-white/10 text-ivory'}`}>{fmt(timeLeft)}</span>
          <button onClick={endEarly} disabled={phase === 'done' || phase === 'closing'} className="inline-flex items-center gap-2 rounded-full bg-signal-red/90 px-4 py-2 text-xs font-medium text-white transition hover:bg-signal-red disabled:opacity-40">
            <PhoneOff className="h-3.5 w-3.5" />End
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* stage */}
        <main className="flex min-h-0 flex-col gap-4">
          {coding && q?.problem ? (
            <>
              <div className="flex shrink-0 items-center gap-4 rounded-[1.4rem] border border-white/10 bg-ink-900/80 p-3 pr-5">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-white/10">
                  <AvaAvatar energy={voice.energy} mode={avatarMode} className="h-full w-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="sx-mono flex items-center gap-2 text-[.6rem] uppercase tracking-[.16em] text-white/45">{statusDot}Ava · {status}</p>
                  <p className="mt-1 line-clamp-2 text-sm leading-6 text-white/80">{caption}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button onClick={recordExplanation} disabled={phase !== 'answering'} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs transition disabled:opacity-35 ${recordingExplain ? 'border-volt bg-volt text-ink-950' : 'border-white/15 text-white/75 hover:border-white/40'}`}>
                    <Mic className="h-3.5 w-3.5" />{recordingExplain ? 'Stop explaining' : explain ? `Explanation · ${Math.round(explain.seconds)}s ✓` : 'Explain approach'}
                  </button>
                  <button onClick={() => submitAnswer({ recording: explain })} disabled={phase !== 'answering' || recordingExplain} className="lx-btn-gold inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs">
                    <span className="relative inline-flex items-center gap-2">{phase === 'processing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Submit solution</span>
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1">
                <InterviewIDE problem={q.problem} language={lang} onLanguage={(l) => { setLang(l); setCode(STARTER[l]); }} code={code} onCode={setCode} />
              </div>
            </>
          ) : (
            <>
              <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-hidden rounded-[1.8rem] border border-white/10 bg-ink-950 px-5 pb-6 pt-16">
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(200,255,46,.07),transparent_60%)]" />
                <div className="pointer-events-none absolute inset-0 opacity-[.35] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,#000_30%,transparent_75%)]" />
                <AvaPortrait energy={voice.energy} mode={avatarMode} />
                <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3 py-1.5 backdrop-blur">
                  {statusDot}
                  <span className="text-xs text-ivory">Ava</span>
                  <span className="sx-mono text-[.58rem] uppercase tracking-[.14em] text-white/45">AI interviewer · {status}</span>
                </div>
                {q && (
                  <div className="sx-mono absolute right-4 top-4 rounded-full border border-white/10 bg-black/55 px-3 py-1.5 text-[.6rem] uppercase tracking-[.14em] text-white/60 backdrop-blur">
                    Q{questionsRef.current.findIndex((x) => x.id === q.id) + 1} · {stages[stageIdx]?.label ?? q.category}
                  </div>
                )}
                {/* captions, under Ava rather than over her face */}
                <div className="relative w-full max-w-3xl text-center">
                  <AnimatePresence mode="wait">
                    {phase === 'processing' ? (
                      <motion.p key="thinking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="sx-mono inline-flex items-center gap-2 text-xs uppercase tracking-[.16em] text-white/60">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-volt" />Ava is listening back to your answer…
                      </motion.p>
                    ) : (
                      <motion.p key={caption} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mx-auto max-h-[22vh] max-w-3xl overflow-y-auto text-[clamp(1rem,1.7vw,1.4rem)] font-medium leading-[1.45] tracking-[-0.01em]">
                        <span className="text-ivory">{spoken}</span><span className="text-white/35">{unspoken}</span>
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* answer dock */}
              <div className="shrink-0 rounded-[1.4rem] border border-white/10 bg-ink-900/80 px-5 py-4">
                {typeMode ? (
                  <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void submitAnswer({ text: typed.trim() }); }}>
                    <textarea value={typed} onChange={(e) => setTyped(e.target.value)} rows={2} placeholder="Type your answer…" className="min-h-[52px] flex-1 resize-none rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-sm text-ivory outline-none placeholder:text-white/30 focus:border-volt/50" />
                    <button type="submit" disabled={phase !== 'answering' || !typed.trim()} className="lx-btn-gold inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm"><span className="relative inline-flex items-center gap-2"><Send className="h-4 w-4" />Send</span></button>
                    <button type="button" onClick={() => { setTypeMode(false); if (phaseRef.current === 'answering' && prefs.current.autoListen) void answerByVoice(true); }} className="grid h-12 w-12 place-items-center rounded-full border border-white/15 text-white/70 hover:text-ivory" title="Answer by voice"><Mic className="h-4 w-4" /></button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="min-w-[180px] flex-1">
                      <p className="sx-mono text-[.6rem] uppercase tracking-[.16em] text-white/45">
                        {voice.listening ? 'Listening — I’ll send it when you pause' : phase === 'answering' ? (autoListen ? 'Press the mic to answer' : 'Press the mic, answer, press again to send') : phase === 'asking' ? 'Ava is asking…' : phase === 'processing' ? 'Transcribing and reviewing…' : 'Interview complete'}
                      </p>
                      <Waveform level={voice.level} active={voice.listening} />
                    </div>
                    {controls}
                    <label className="flex items-center gap-2 text-xs text-white/50">
                      <input type="checkbox" checked={autoListen} onChange={(e) => setAutoListen(e.target.checked)} className="accent-[#c8ff2e]" />
                      Hands-free
                    </label>
                  </div>
                )}
                {error && <p role="alert" className="mt-2 text-sm text-signal-amber">{error}</p>}
              </div>
            </>
          )}
          {coding && error && <p role="alert" className="text-sm text-signal-amber">{error}</p>}
        </main>

        {/* transcript */}
        <aside className="hidden min-h-0 flex-col overflow-hidden rounded-[1.4rem] border border-white/10 bg-ink-900/70 lg:flex">
          <SelfView stream={cameraStream} level={voice.level} listening={voice.listening} />
          <div className="flex items-center justify-between border-y border-white/[.07] px-5 py-3.5">
            <p className="sx-eyebrow">Transcript</p>
            <span className="sx-mono text-[.58rem] uppercase tracking-[.14em] text-white/30">{questionsRef.current.length} questions</span>
          </div>
          <div ref={logRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            {messages.map((m) => (
              <div key={m.id} className={m.from === 'you' ? 'pl-8' : 'pr-6'}>
                <p className={`sx-mono mb-1 text-[.56rem] uppercase tracking-[.16em] ${m.from === 'ava' ? 'text-volt' : 'text-right text-white/40'}`}>{m.from === 'ava' ? 'Ava' : 'You'}</p>
                <p className={`rounded-2xl px-4 py-3 text-[.86rem] leading-6 ${m.from === 'ava' ? 'rounded-tl-sm border border-white/10 bg-white/[.03] text-white/85' : `rounded-tr-sm ${m.code ? 'sx-mono border border-volt/25 bg-volt/[.06] text-xs text-volt' : 'bg-ivory/[.92] text-ink-950'}`}`}>{m.text}</p>
              </div>
            ))}
            {phase === 'processing' && (
              <div className="flex gap-1.5 pl-1" aria-label="Ava is thinking">
                {[0, 1, 2].map((i) => <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-volt" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }} />)}
              </div>
            )}
          </div>
          <div className="border-t border-white/[.07] px-5 py-3 text-xs leading-5 text-white/40">
            Speak naturally — answers are transcribed with Sarvam AI and reviewed after each question.
          </div>
        </aside>
      </div>
    </div>
  );
};

export default TechnicalInterviewView;
