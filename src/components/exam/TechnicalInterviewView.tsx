import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, FileText, Loader2, Mic, Sparkles, Square, Upload, Volume2, VolumeX } from 'lucide-react';
import { apiPost } from '@/lib/api';
import type { QuestionBankRow } from '@/lib/examRounds';
import { scoreAnswer } from '@/lib/examRounds';
import QuestionNavigator from './QuestionNavigator';

interface TechnicalInterviewViewProps {
  sessionId: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onQuestionsUpdate: (questions: QuestionBankRow[]) => void;
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string>; questionScores?: Record<string, number> }) => void;
}

interface CvProfile {
  name?: string;
  headline?: string;
  yearsExperience?: number;
  skills?: string[];
  education?: string;
  projects?: Array<{ name: string; tech?: string[]; summary?: string }>;
}

interface Graded {
  score: number | null;
  feedback: string;
}

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;

function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  return btoa(binary);
}

/**
 * Voice interview: the candidate uploads a CV, the server (Groq) parses it and writes hard,
 * CV-specific questions. Each question is read aloud, the candidate answers by voice, and the
 * answer is transcribed and graded.
 */
const TechnicalInterviewView = ({ sessionId, durationMin, questions, onQuestionsUpdate, onSubmit }: TechnicalInterviewViewProps) => {
  const [stage, setStage] = useState<'cv' | 'interview'>('cv');
  const [cvName, setCvName] = useState('');
  const [profile, setProfile] = useState<CvProfile | null>(null);
  const [aiGenerated, setAiGenerated] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [cvError, setCvError] = useState('');

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [graded, setGraded] = useState<Record<string, Graded>>({});
  const [timeLeft, setTimeLeft] = useState(durationMin * 60);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [autoRead, setAutoRead] = useState(true);
  const [voiceError, setVoiceError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const question = questions[currentIndex];
  // roughly three minutes per question, never less than the configured length
  const interviewMinutes = Math.max(durationMin, questions.length * 3);
  const beginInterview = () => {
    setTimeLeft(interviewMinutes * 60);
    setStage('interview');
  };
  const maxPoints = useMemo(() => questions.reduce((sum, item) => sum + item.points, 0), [questions]);

  const finish = () => {
    window.speechSynthesis?.cancel();
    const questionScores: Record<string, number> = {};
    for (const item of questions) {
      const g = graded[item.id];
      questionScores[item.id] = g && g.score !== null ? g.score : scoreAnswer(item, answers[item.id] ?? '');
    }
    const score = Object.values(questionScores).reduce((a, b) => a + b, 0);
    onSubmit({ score, pct: maxPoints ? Math.round((score / maxPoints) * 100) : 0, answers, questionScores });
  };

  // interview timer only runs once the interview has started
  useEffect(() => {
    if (stage !== 'interview') return;
    if (timeLeft <= 0) {
      finish();
      return;
    }
    const timer = window.setTimeout(() => setTimeLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, stage]);

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const speak = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.97;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  // read each new question aloud
  useEffect(() => {
    if (stage !== 'interview' || !question) return;
    if (autoRead) speak(question.prompt);
    else stopSpeaking();
    return () => window.speechSynthesis?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, stage, question?.id, autoRead]);

  const uploadCv = async (file: File) => {
    setCvError('');
    if (file.size > 3 * 1024 * 1024) {
      setCvError('That CV is larger than 3 MB. Upload a smaller PDF, or a TXT/Markdown version.');
      return;
    }
    setParsing(true);
    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const body = isPdf
        ? { fileName: file.name, fileBase64: toBase64(await file.arrayBuffer()), contentType: 'application/pdf' }
        : { fileName: file.name, text: await file.text() };
      const result = await apiPost<{ keywords: string[]; profile: CvProfile | null; aiGenerated: boolean; questions: QuestionBankRow[] }>(
        `/api/exam/sessions/${sessionId}/cv`,
        body,
      );
      setCvName(file.name);
      setProfile(result.profile ?? { skills: result.keywords });
      setAiGenerated(result.aiGenerated);
      if (result.questions.length) {
        onQuestionsUpdate(result.questions);
        setCurrentIndex(0);
        setAnswers({});
        setGraded({});
      }
    } catch (error) {
      setCvError(error instanceof Error ? error.message : 'Unable to read the CV.');
    } finally {
      setParsing(false);
    }
  };

  const recordVoice = async () => {
    if (!question) return;
    if (recordingId === question.id) {
      recorderRef.current?.stop();
      return;
    }
    setVoiceError('');
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) {
      setVoiceError('Voice recording is not supported by this browser. Type your answer instead.');
      return;
    }
    stopSpeaking();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setVoiceError('Microphone access was blocked. Allow it in the browser, or type your answer instead.');
      return;
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((type) => MediaRecorder.isTypeSupported(type)) ?? 'audio/webm';
    const recorder = new MediaRecorder(stream, { mimeType });
    const qid = question.id;
    chunksRef.current = [];
    recorderRef.current = recorder;
    setRecordingId(qid);
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      setRecordingId(null);
      setProcessingId(qid);
      try {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const mediaBase64 = toBase64(await blob.arrayBuffer());
        const result = await apiPost<{ transcript: string; score: number | null; feedback: string }>(`/api/exam/sessions/${sessionId}/voice-recordings`, {
          questionId: qid,
          mediaBase64,
          contentType: mimeType.split(';')[0],
        });
        if (result.transcript) setAnswers((prev) => ({ ...prev, [qid]: result.transcript }));
        setGraded((prev) => ({ ...prev, [qid]: { score: result.score, feedback: result.feedback } }));
        if (!result.transcript) setVoiceError('We could not hear any speech. Try again, closer to the microphone, or type your answer.');
      } catch (error) {
        setVoiceError(error instanceof Error ? error.message : 'Could not process the recording.');
      } finally {
        setProcessingId(null);
      }
    };
    recorder.start();
  };

  /* ------------------------------------------------------------------ CV stage */
  if (stage === 'cv') {
    return (
      <div className="hirex-app-shell min-h-screen px-4 py-16">
        <div className="mx-auto max-w-2xl">
          <p className="mb-4 inline-flex items-center gap-3 text-[.72rem] font-semibold uppercase tracking-[.28em] text-champagne">
            <span className="h-px w-8 bg-champagne/60" /> Technical interview
          </p>
          <h1 className="font-display text-5xl leading-[1] text-ivory sm:text-6xl">
            Start with your <em className="lx-text-gold">CV.</em>
          </h1>
          <p className="mt-5 text-lg leading-8 text-white/55">
            Hirex reads your CV and runs a real interview: you introduce yourself, walk through your projects in depth, then face DSA, DBMS and CS-fundamentals questions. You hear each question aloud and answer by voice.
          </p>

          <label
            className={`mt-9 flex cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed px-6 py-12 text-center transition ${
              parsing ? 'border-champagne/50 bg-champagne/[.06]' : 'border-white/20 bg-white/[.03] hover:border-champagne/50 hover:bg-white/[.05]'
            }`}
          >
            {parsing ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-champagne" />
                <p className="mt-4 font-medium text-ivory">Reading your CV and writing your questions…</p>
                <p className="mt-1 text-sm text-white/45">This takes a few seconds.</p>
              </>
            ) : (
              <>
                <Upload className="h-8 w-8 text-champagne" />
                <p className="mt-4 font-medium text-ivory">{cvName ? 'Upload a different CV' : 'Upload your CV'}</p>
                <p className="mt-1 text-sm text-white/45">PDF, TXT or Markdown · text-based files only</p>
              </>
            )}
            <input
              type="file"
              className="sr-only"
              disabled={parsing}
              accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
              onChange={(event) => event.target.files?.[0] && uploadCv(event.target.files[0])}
            />
          </label>

          {cvError && <p role="alert" className="mt-4 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{cvError}</p>}

          {cvName && !parsing && (
            <div className="hirex-card mt-6 p-6">
              <div className="flex items-center gap-2 text-sm text-champagne">
                <Check className="h-4 w-4" /> {cvName}
                {aiGenerated && <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-champagne/30 bg-champagne/10 px-2.5 py-1 text-[.7rem] font-semibold uppercase tracking-wider"><Sparkles className="h-3 w-3" /> AI-written questions</span>}
              </div>
              {profile?.name && <p className="mt-4 font-display text-2xl text-ivory">{profile.name}</p>}
              {profile?.headline && <p className="text-sm text-white/55">{profile.headline}{profile.yearsExperience ? ` · ${profile.yearsExperience} yrs` : ''}</p>}
              {!!profile?.skills?.length && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {profile.skills.slice(0, 14).map((s) => (
                    <span key={s} className="rounded-full border border-white/10 bg-white/[.05] px-3 py-1 text-xs text-white/70">{s}</span>
                  ))}
                </div>
              )}
              <p className="mt-5 text-sm text-white/55">{questions.length} questions · about {interviewMinutes} minutes · introduction, projects, DSA, DBMS and CS fundamentals</p>
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              onClick={beginInterview}
              disabled={!cvName || parsing}
              className="lx-btn-gold inline-flex h-12 items-center gap-2 rounded-full px-8 text-[.92rem] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Begin interview <ArrowRight className="h-4 w-4" />
            </button>
            {!cvName && (
              <button onClick={beginInterview} disabled={parsing || !questions.length} className="text-sm text-white/45 underline-offset-4 hover:text-ivory hover:underline disabled:opacity-40">
                Skip and use general questions
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------ interview stage */
  if (!question) return <div className="hirex-app-shell flex min-h-screen items-center justify-center text-white">No technical interview questions configured.</div>;
  const g = graded[question.id];
  const recording = recordingId === question.id;
  const processing = processingId === question.id;

  return (
    <div className="hirex-app-shell min-h-screen px-4 pb-24">
      <div className="mx-auto max-w-6xl space-y-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-3 text-[.72rem] font-semibold uppercase tracking-[.28em] text-champagne"><span className="h-px w-8 bg-champagne/60" /> Voice interview</p>
            <h1 className="mt-3 font-display text-4xl text-ivory">Question {currentIndex + 1} <span className="text-white/35">of {questions.length}</span></h1>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.05] px-4 py-2 text-sm text-ivory"><Clock className="h-4 w-4 text-champagne" /> {formatTime(timeLeft)}</span>
        </div>

        <div className="h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-champagne-deep to-champagne-light transition-all duration-500" style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }} /></div>

        <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <QuestionNavigator questions={questions} currentIndex={currentIndex} answers={answers} onSelect={setCurrentIndex} />

          <div className="hirex-card p-7 sm:p-9">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-champagne/25 bg-champagne/10 px-3 py-1 text-[.7rem] font-semibold uppercase tracking-wider text-champagne"><FileText className="h-3 w-3" /> {question.subtopic ?? question.category}</span>
              <button onClick={() => setAutoRead((v) => !v)} className="inline-flex items-center gap-2 text-xs text-white/50 hover:text-ivory">
                {autoRead ? <Volume2 className="h-4 w-4 text-champagne" /> : <VolumeX className="h-4 w-4" />} Auto-read questions {autoRead ? 'on' : 'off'}
              </button>
            </div>

            <h2 className="mt-6 font-display text-[1.7rem] leading-[1.25] text-ivory sm:text-[2rem]">{question.prompt}</h2>

            <div className="mt-7 flex flex-wrap gap-3">
              <button onClick={() => (speaking ? stopSpeaking() : speak(question.prompt))} className="lx-btn-glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm">
                {speaking ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />} {speaking ? 'Stop' : 'Hear question'}
              </button>
              <button
                onClick={recordVoice}
                disabled={processing}
                className={`inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-medium transition disabled:opacity-60 ${recording ? 'animate-pulse bg-red-600 text-white hover:bg-red-700' : 'lx-btn-gold'}`}
              >
                {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {processing ? 'Transcribing…' : recording ? 'Stop and submit answer' : g ? 'Record again' : 'Answer by voice'}
              </button>
            </div>
            {recording && <p className="mt-3 text-sm text-red-300">Recording… speak your answer, then press stop.</p>}
            {voiceError && <p role="alert" className="mt-3 text-sm text-red-300">{voiceError}</p>}

            <label className="mt-7 block">
              <span className="mb-2 block text-[.68rem] font-semibold uppercase tracking-[.18em] text-white/45">Your answer (transcribed from voice — you can edit it)</span>
              <textarea
                value={answers[question.id] ?? ''}
                onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))}
                placeholder="Your spoken answer will appear here…"
                className="min-h-[180px] w-full rounded-2xl border border-white/10 bg-white/[.04] p-4 text-[.95rem] leading-7 text-ivory placeholder:text-white/30 outline-none focus:border-champagne/60 focus:ring-4 focus:ring-champagne/10"
              />
            </label>

            {g && g.score !== null && (
              <div className="mt-5 flex gap-4 rounded-2xl border border-champagne/20 bg-champagne/[.06] p-4">
                <div className="text-center"><p className="font-display text-4xl leading-none text-champagne">{g.score}<span className="text-lg text-white/40">/10</span></p><p className="mt-1 text-[.62rem] uppercase tracking-widest text-white/40">AI score</p></div>
                <p className="text-sm leading-6 text-white/70">{g.feedback}</p>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-between lg:pr-48">
          <button disabled={currentIndex === 0} onClick={() => setCurrentIndex((value) => value - 1)} className="lx-btn-glass inline-flex h-11 items-center rounded-full px-6 text-sm disabled:opacity-40">Previous</button>
          {currentIndex === questions.length - 1 ? (
            <button onClick={finish} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-7 text-sm">Submit interview <Check className="h-4 w-4" /></button>
          ) : (
            <button onClick={() => setCurrentIndex((value) => value + 1)} className="lx-btn-gold inline-flex h-11 items-center gap-2 rounded-full px-7 text-sm">Next <ArrowRight className="h-4 w-4" /></button>
          )}
        </div>
      </div>
    </div>
  );
};

export default TechnicalInterviewView;
