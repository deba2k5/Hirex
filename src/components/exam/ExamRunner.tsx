import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Camera, Clock3, LogOut, MonitorUp, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { loadFaceLandmarker, detectFrame } from '@/lib/faceMesh';
import { createStrikeTracker, createViolationPolicy, type ConfirmedViolation } from '@/utils/proctorEngine';
import { abandonSession, fetchSavedAnswers, fetchSessionQuestions, submitRoundResponses, recordRoundScore, scoreAnswer, type QuestionBankRow, type RoundName } from '@/lib/examRounds';
import RoundView from './RoundView';
import EnglishCommunicationView from './EnglishCommunicationView';
import CodingRoundView from './CodingRoundView';
import Coding2RoundView from './Coding2RoundView';
import ExamReport from './ExamReport';
import TechnicalInterviewView from './TechnicalInterviewView';

interface ExamRunnerProps {
  sessionId: string;
  onExamComplete: () => void;
}

interface SessionInfo {
  companyId: string;
  currentRound: RoundName | null;
  status: string;
  englishPct?: number | null;
  aptitudePct?: number | null;
  aiTechnicalPct?: number | null;
  section?: string | null;
  examTitle?: string | null;
  deadlineAt?: string | null;
  roundStartedAt?: string | null;
  serverNow?: string;
}

interface CompanyDurations {
  technicalDurationMin: number;
  englishDurationMin: number;
  aptitudeDurationMin: number;
  aiTechnicalDurationMin: number;
  coding1DurationMin: number;
  coding2DurationMin: number;
  technicalInterviewDurationMin: number;
  personalDurationMin: number;
  hrDurationMin: number;
}

const PRESENCE_CHECK_MS = 1000;

/**
 * The camera can still be held for a moment by the previous section (or another tab),
 * which shows up as NotReadableError / NotFoundError. Retry briefly, then fall back to
 * any camera before giving up. A denied permission is final.
 */
async function openCamera(): Promise<MediaStream> {
  const tries: MediaStreamConstraints[] = [
    { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } },
    { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } },
    { video: true },
  ];
  let last: unknown;
  for (let i = 0; i < tries.length; i++) {
    try {
      return await navigator.mediaDevices.getUserMedia(tries[i]);
    } catch (err) {
      last = err;
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) throw err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  if (last instanceof DOMException && (last.name === 'NotFoundError' || last.name === 'NotReadableError')) {
    throw new Error('No camera is available. Connect a camera, close other apps or tabs using it, then try again.');
  }
  throw last;
}
const MAX_YAW_DEG = 30;
const MAX_PITCH_DEG = 25;

const ROUND_TITLES: Record<RoundName, string> = {
  english: 'English Communication Round',
  aptitude: 'Hard Aptitude Round',
  ai_technical: 'AI Literacy and Technical Knowledge',
  coding1: 'Coding 1 · DSA',
  coding2: 'Coding 2 · AI-Assisted and Debugging',
  technical_interview: 'Voice-Assisted Technical Interview',
  technical: 'Technical Round',
  personal: 'Personal Round',
  hr: 'HR Round',
  scheduled: 'Scheduled exam',
};

function captureBase64Jpeg(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  canvas.width = video.videoWidth || 320;
  canvas.height = video.videoHeight || 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  // dataURL is "data:image/jpeg;base64,<...>" — server only wants the payload after the comma.
  return canvas.toDataURL('image/jpeg', 0.7).split(',')[1] ?? null;
}

/**
 * Owns the camera + continuous proctoring for the whole exam session (never torn down
 * between rounds), and sequentially renders English -> Technical -> Personal -> HR content sourced
 * from the question bank, persisting every answer to examResponses.
 */
const ExamRunner = ({ sessionId, onExamComplete }: ExamRunnerProps) => {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [durations, setDurations] = useState<CompanyDurations | null>(null);
  const [questions, setQuestions] = useState<QuestionBankRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [questionsReady, setQuestionsReady] = useState(false);
  const [initError, setInitError] = useState('');
  const [ended, setEnded] = useState<'submitted' | 'auto_submitted' | null>(null);
  const [liveViolations, setLiveViolations] = useState<ConfirmedViolation[]>([]);
  const [secureExamStarted, setSecureExamStarted] = useState(false);
  const [savedAnswers, setSavedAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const clockSkew = useRef(0); // server time minus browser time
  const screenStreamRef = useRef<MediaStream | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strikeTracker = useRef(createStrikeTracker());
  const violationPolicy = useRef(createViolationPolicy());
  const presenceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const endedRef = useRef(false);

  const stopEverything = useCallback(() => {
    if (presenceIntervalRef.current) clearInterval(presenceIntervalRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  const startSecureExam = async () => {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = screenStream;
      screenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (!endedRef.current) recordViolation({ type: 'SCREEN_SHARE_STOPPED', severity: 'critical', message: 'Screen sharing was stopped.' });
      });
      setSecureExamStarted(true);
    } catch (err) {
      setLiveViolations([{ type: 'SCREEN_SHARE_STOPPED', severity: 'warning', message: err instanceof Error ? err.message : 'Screen sharing is required.' }]);
    }
  };

  const recordViolation = useCallback(
    async (violation: ConfirmedViolation) => {
      if (endedRef.current) return;
      setLiveViolations((prev) => [...prev, violation]);

      if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
      const snapshotBase64 = videoRef.current ? captureBase64Jpeg(videoRef.current, canvasRef.current) : null;

      const saved = await apiPost<{ ok: boolean; exempt?: boolean }>(`/api/exam/sessions/${sessionId}/violations`, {
        type: violation.type,
        severity: violation.severity,
        message: violation.message,
        snapshotBase64,
      }).catch(() => null);
      // approved assistive technology: the server noted it, but it is not a flag and never ends the exam
      if (saved?.exempt) {
        setLiveViolations((prev) => prev.filter((v) => v !== violation));
        return;
      }

      const policyResult = violationPolicy.current.record();
      if (policyResult.shouldAutoSubmit) {
        endedRef.current = true;
        stopEverything();
        await apiPost(`/api/exam/sessions/${sessionId}/auto-submit`);
        setEnded('auto_submitted');
      }
    },
    [sessionId, stopEverything],
  );

  const handleTabHidden = useCallback(() => {
    if (document.hidden) recordViolation({ type: 'TAB_HIDDEN', severity: 'warning', message: 'Browser tab lost focus or was hidden.' });
  }, [recordViolation]);

  // No assistant chat (and nothing covering the camera preview) while an exam is open.
  useEffect(() => {
    document.body.classList.add('hirex-exam-active');
    return () => document.body.classList.remove('hirex-exam-active');
  }, []);

  useEffect(() => {
    if (videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [loading, secureExamStarted]);

  // Load session + camera + models once.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const t0 = Date.now();
        const { session: sessionRow } = await apiGet<{ session: SessionInfo }>(`/api/exam/sessions/${sessionId}`);
        if (cancelled || !sessionRow) return;
        if (sessionRow.serverNow) clockSkew.current = new Date(sessionRow.serverNow).getTime() - (t0 + Date.now()) / 2;
        setSession(sessionRow);

        const { company } = await apiGet<{ company: CompanyDurations }>(`/api/companies/${sessionRow.companyId}`);
        if (!cancelled && company) setDurations(company);

        const stream = await openCamera();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const landmarker = await loadFaceLandmarker();
        if (cancelled) return;

      presenceIntervalRef.current = setInterval(() => {
        if (!videoRef.current || endedRef.current) return;
        const frame = detectFrame(landmarker, videoRef.current, performance.now());
        if (!frame) return;

        if (frame.faceCount === 0) {
          strikeTracker.current.clear('MULTIPLE_FACES');
          strikeTracker.current.clear('LOOKING_AWAY');
          const confirmed = strikeTracker.current.strike('NO_FACE');
          if (confirmed) recordViolation(confirmed);
          return;
        }
        strikeTracker.current.clear('NO_FACE');

        if (frame.faceCount > 1) {
          const confirmed = strikeTracker.current.strike('MULTIPLE_FACES');
          if (confirmed) recordViolation(confirmed);
        } else {
          strikeTracker.current.clear('MULTIPLE_FACES');
        }

        const lookingAway =
          (frame.yawDeg !== null && Math.abs(frame.yawDeg) > MAX_YAW_DEG) ||
          (frame.pitchDeg !== null && Math.abs(frame.pitchDeg) > MAX_PITCH_DEG);
        if (lookingAway) {
          const confirmed = strikeTracker.current.strike('LOOKING_AWAY');
          if (confirmed) recordViolation(confirmed);
        } else {
          strikeTracker.current.clear('LOOKING_AWAY');
        }
      }, PRESENCE_CHECK_MS);

        document.addEventListener('visibilitychange', handleTabHidden);
        if (!cancelled) setLoading(false);
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof DOMException && err.name === 'NotAllowedError'
            ? `Camera permission was denied. Allow camera access for ${window.location.origin}, then refresh and start the section again.`
            : err instanceof Error
              ? err.message
              : 'Unable to initialize the proctored exam.';
          setInitError(message);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleTabHidden);
      stopEverything();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Fetch this round's questions whenever currentRound changes.
  useEffect(() => {
    if (!session?.companyId || !session.currentRound) return;
    // the voice interview writes its own questions as it goes
    if (session.currentRound === 'technical_interview') {
      setQuestions([]);
      setQuestionsReady(true);
      return;
    }
    let cancelled = false;
    setQuestionsReady(false);
    Promise.all([
      fetchSessionQuestions(sessionId, session.currentRound),
      // saved answers come back after a reload or a lost connection, in practice sections too
      fetchSavedAnswers(sessionId),
    ])
      .then(([rows, saved]) => {
        if (cancelled) return;
        setQuestions(rows);
        setSavedAnswers(saved);
        setQuestionsReady(true);
      })
      .catch((err) => !cancelled && setInitError(err instanceof Error ? err.message : 'Unable to load the questions for this section.'));
    return () => {
      cancelled = true;
    };
  }, [sessionId, session?.companyId, session?.currentRound]);

  // Leaving mid-attempt closes the session: coming back starts a new one with new questions and fresh AI credits.
  const exitExam = () => {
    endedRef.current = true;
    stopEverything();
    void abandonSession(sessionId);
    onExamComplete();
  };

  // scheduled exams save as the candidate types (only the answered questions)
  const autosaveRound = (session?.currentRound ?? 'scheduled') as RoundName;
  const autosave = useCallback(async (answers: Record<string, string>) => {
    // the server scores each answer itself; any score sent from here is ignored
    const rows = Object.entries(answers).map(([questionId, answer]) => ({ questionId, round: autosaveRound, answer, score: 0 }));
    await submitRoundResponses(sessionId, rows);
  }, [sessionId, autosaveRound]);

  const handleRoundSubmit = async (round: RoundName, result: { score: number; pct: number; answers: Record<string, string>; questionScores?: Record<string, number> }) => {
    if (round === 'scheduled') setSubmitting(true);
    await submitRoundResponses(
      sessionId,
      questions.map((q) => ({
        questionId: q.id,
        round,
        answer: result.answers[q.id] ?? '',
        score: result.questionScores?.[q.id] ?? scoreAnswer(q, result.answers[q.id] ?? ''),
      })),
    );
    await recordRoundScore(sessionId, round, result.score, result.pct);

    const { session: updated } = await apiGet<{ session: SessionInfo }>(`/api/exam/sessions/${sessionId}`);

    if (!updated || updated.status === 'submitted') {
      endedRef.current = true;
      stopEverything();
      setEnded('submitted');
      return;
    }
    setSession(updated);
  };

  if (ended) {
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center p-4">
        <ExamReport sessionId={sessionId} onContinue={onExamComplete} />
      </div>
    );
  }

  if (initError) {
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center p-4">
        <Card className="w-full max-w-lg bg-paper-50 border-red-500/50">
          <CardHeader>
            <CardTitle className="text-ink">{session?.currentRound ? ROUND_TITLES[session.currentRound] : 'This section'} could not open</CardTitle>
            <CardDescription className="text-red-700">{initError}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={exitExam} className="w-full lx-btn-gold">Back to your assessments</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!secureExamStarted) {
    return (
      <div className="hirex-app-shell flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-xl border border-[#e4e4ea] bg-white p-7 shadow-[0_1px_2px_rgba(16,24,40,.04),0_24px_60px_-30px_rgba(16,24,60,.25)] sm:p-9">
          <p className="mw-chip"><i><ShieldCheck /></i>Proctored section</p>
          <h1 className="mt-5 text-[2.4rem] leading-none text-ink">Ready when <em>you are</em></h1>
          <p className="mt-3 text-[.95rem] leading-relaxed text-ink/70">Camera and screen sharing are needed for proctoring. Share your entire screen when your browser asks. You can exit the exam at any time.</p>
          <ul className="mt-6 divide-y divide-[#ececef] rounded-lg border border-[#ececef]">
            {([[Camera, 'Camera', 'Checks that you are present and alone'], [MonitorUp, 'Entire screen', 'Stays shared until you submit'], [Clock3, 'Timer', 'Shown at the top while you answer']] as const).map(([Icon, t, d]) => (
              <li key={t} className="flex items-center gap-3 px-4 py-3">
                <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-brand-soft text-brand"><Icon className="h-4 w-4" /></span>
                <span className="text-[.88rem]"><span className="font-medium text-ink">{t}</span><span className="block text-[.8rem] text-ink/60">{d}</span></span>
              </li>
            ))}
          </ul>
          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
            <button type="button" onClick={startSecureExam} className="lx-btn-gold inline-flex h-11 flex-1 items-center justify-center rounded-full px-5 text-[.9rem]">Enable camera and screen sharing</button>
            <button type="button" onClick={exitExam} className="lx-btn-glass inline-flex h-11 items-center justify-center rounded-full px-6 text-[.9rem]">Exit</button>
          </div>
        </div>
      </div>
    );
  }

  if (submitting && !ended) {
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center p-6">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-6 h-12 w-12 animate-spin rounded-full border-2 border-ink/[.12] border-t-brand" />
          <h2 className="text-2xl text-ink">Submitting your exam</h2>
          <p className="mt-3 text-sm leading-6 text-ink/70">Multiple-choice answers are marked instantly; written answers are being marked by the AI. This can take a minute.</p>
        </div>
      </div>
    );
  }

  if (loading || !session?.currentRound || !durations || !questionsReady) {
    const preparing = !loading && Boolean(session?.currentRound) && !questionsReady;
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center p-6">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-6 h-12 w-12 animate-spin rounded-full border-2 border-ink/[.12] border-t-brand" />
          <p className="sx-eyebrow text-brand">{preparing ? 'Fresh attempt' : 'Proctored exam'}</p>
          <h2 className="mt-2 text-2xl text-ink">{preparing ? 'Preparing your question set' : 'Loading your exam'}</h2>
          {preparing && (
            <p className="mt-3 text-sm leading-6 text-ink/70">
              Every attempt gets its own questions. If you have already seen most of this section, new ones are being
              written and checked for you. This can take up to a minute.
            </p>
          )}
          <Button onClick={exitExam} variant="outline" className="mt-8 border-ink/[.16] text-ink/75">Exit</Button>
        </div>
      </div>
    );
  }

  const sectionMin =
    session.currentRound === 'scheduled'
      ? Math.max(0.05, ((session.deadlineAt ? new Date(session.deadlineAt).getTime() : Date.now()) - (Date.now() + clockSkew.current)) / 60_000)
      : session.currentRound === 'english'
      ? durations.englishDurationMin
      : session.currentRound === 'aptitude'
      ? durations.aptitudeDurationMin
      : session.currentRound === 'ai_technical'
      ? durations.aiTechnicalDurationMin
      : session.currentRound === 'coding1'
      ? durations.coding1DurationMin
      : session.currentRound === 'coding2'
      ? durations.coding2DurationMin
      : session.currentRound === 'technical_interview'
      ? durations.technicalInterviewDurationMin
      : session.currentRound === 'technical'
      ? durations.technicalDurationMin
      : session.currentRound === 'personal'
        ? durations.personalDurationMin
        : durations.hrDurationMin;
  // practice: count down from when this round began (server time), so resuming does not restart the clock
  const roundStart = session.roundStartedAt ? new Date(session.roundStartedAt).getTime() : null;
  const durationMin = session.currentRound === 'scheduled' || !roundStart
    ? sectionMin
    : Math.max(0.05, sectionMin - (Date.now() + clockSkew.current - roundStart) / 60_000);

  // the voice interview lays out its own camera tile, title and end control
  const isInterview = session.currentRound === 'technical_interview';
  return (
    <div className="hirex-app-shell relative min-h-screen">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={isInterview ? 'pointer-events-none fixed bottom-0 right-0 z-0 h-px w-px opacity-0' : 'fixed bottom-4 right-4 z-50 h-28 w-40 rounded-xl border-2 border-white bg-ink object-cover shadow-[0_10px_30px_-10px_rgba(16,24,60,.45)]'}
      />
      {!isInterview && <button type="button" onClick={exitExam} className="fixed bottom-4 left-4 z-50 inline-flex h-10 items-center gap-2 rounded-full border border-[#e4e4ea] bg-white px-4 text-[.82rem] font-medium text-signal-red shadow-[0_6px_20px_-10px_rgba(16,24,60,.35)] transition-colors hover:border-signal-red/30 hover:bg-[#fff5f5]"><LogOut className="h-3.5 w-3.5" />Exit exam</button>}

      {liveViolations.length > 0 && (
        <div className={`fixed right-4 z-50 max-w-xs space-y-1 ${isInterview ? 'top-[4.6rem]' : 'top-4'}`}>
          {liveViolations.slice(-3).map((v, i) => (
            <div key={i} className="flex items-center gap-2 rounded-lg border border-[#f5c2c7] bg-[#fdecee] px-3 py-2 shadow-[0_6px_20px_-12px_rgba(155,18,38,.45)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#9b1226]" />
              <p className="text-xs text-[#9b1226]">{v.message}</p>
            </div>
          ))}
        </div>
      )}

      {!isInterview && (
        <span className="fixed left-4 top-4 z-50 hidden items-center gap-2 rounded-full border border-[#e4e4ea] bg-white/90 px-3 py-1.5 text-[.74rem] font-medium text-ink/80 shadow-[0_1px_2px_rgba(16,24,40,.05)] backdrop-blur xl:inline-flex">
          <span className="h-1.5 w-1.5 animate-pulse-ring rounded-full bg-brand" />
          Proctoring on · {session.currentRound === 'english' ? 'English Communication' : session.currentRound === 'scheduled' ? `Scheduled exam · ${session.examTitle ?? ''}` : ROUND_TITLES[session.currentRound]}
        </span>
      )}

      {session.currentRound === 'english' ? (
        <EnglishCommunicationView
          sessionId={sessionId}
          durationMin={durationMin}
          questions={questions}
          onSubmit={(result) => handleRoundSubmit('english', result)}
        />
      ) : session.currentRound === 'coding1' ? (
        <CodingRoundView
          sessionId={sessionId}
          durationMin={durationMin}
          questions={questions}
          onSubmit={(result) => handleRoundSubmit('coding1', result)}
        />
      ) : session.currentRound === 'coding2' ? (
        <Coding2RoundView
          sessionId={sessionId}
          durationMin={durationMin}
          questions={questions}
          onSubmit={(result) => handleRoundSubmit('coding2', result)}
        />
      ) : session.currentRound === 'technical_interview' ? (
        <TechnicalInterviewView
          sessionId={sessionId}
          durationMin={durationMin}
          questions={questions}
          onQuestionsUpdate={setQuestions}
          cameraStream={streamRef.current}
          onExit={exitExam}
          onSubmit={(result) => handleRoundSubmit('technical_interview', result)}
        />
      ) : session.currentRound === 'scheduled' ? (
        <RoundView
          key="scheduled"
          title={session.examTitle ?? ROUND_TITLES.scheduled}
          durationMin={durationMin}
          questions={questions}
          initialAnswers={savedAnswers}
          onAutosave={autosave}
          examMode
          onSubmit={(result) => void handleRoundSubmit('scheduled', result).catch((err) => {
            setSubmitting(false);
            setInitError(err instanceof Error ? err.message : 'Could not submit. Your saved answers are kept and will be marked when the exam closes.');
          })}
        />
      ) : <RoundView
        key={session.currentRound}
        title={ROUND_TITLES[session.currentRound]}
        durationMin={durationMin}
        questions={questions}
        initialAnswers={savedAnswers}
        onAutosave={autosave}
        onSubmit={(result) => handleRoundSubmit(session.currentRound as RoundName, result)}
      />}
    </div>
  );
};

export default ExamRunner;
