import { useCallback, useEffect, useState } from 'react';
import { Loader, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiGet } from '@/lib/api';
import EnrollFace from '@/components/auth/EnrollFace';
import ConsentGate from '@/components/privacy/ConsentGate';
import ExamFaceGate from './ExamFaceGate';

interface FaceCheckStepProps {
  sessionId: string;
  /** The exam may open: the session is past the gate (or never had one). */
  onCleared: () => void;
  /** The candidate leaves; the attempt stays at the gate for when they come back. */
  onCancel: () => void;
}

type Stage = 'loading' | 'enroll' | 'check' | 'review' | 'error';

const GATE = 'face_gate_pending';
const REVIEW = 'pending_manual_review';
const POLL_MS = 5000;

/**
 * Scheduled exams open only after a face check and a recruiter's approval (see server/lib/faceGate.js).
 * Practice sessions are never held, so they pass straight through.
 */
const FaceCheckStep = ({ sessionId, onCleared, onCancel }: FaceCheckStepProps) => {
  const [stage, setStage] = useState<Stage>('loading');
  const [error, setError] = useState('');

  const sessionStatus = useCallback(
    async () => (await apiGet<{ session: { status: string } }>(`/api/exam/sessions/${sessionId}`)).session.status,
    [sessionId],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await sessionStatus();
        if (cancelled) return;
        if (status === REVIEW) return setStage('review');
        if (status !== GATE) return onCleared();
        const { user } = await apiGet<{ user: { faceEnrolled?: boolean } }>('/api/auth/me');
        if (!cancelled) setStage(user.faceEnrolled ? 'check' : 'enroll');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load this exam.');
          setStage('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionStatus, onCleared]);

  // waiting for the recruiter: the exam opens by itself once they approve
  useEffect(() => {
    if (stage !== 'review') return;
    let stopped = false;
    const tick = async () => {
      try {
        const status = await sessionStatus();
        if (stopped) return;
        if (status === GATE) setStage('check'); // a recruiter sent it back for another try
        else if (status !== REVIEW) onCleared();
      } catch {
        /* keep waiting through a dropped request */
      }
    };
    const t = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [stage, sessionStatus, onCleared]);

  if (stage === 'enroll') {
    return (
      <ConsentGate notices={['face_enrollment']} onCancel={onCancel}>
        <EnrollFace onEnrolled={() => setStage('check')} onCancel={onCancel} />
      </ConsentGate>
    );
  }
  if (stage === 'check') {
    return <ExamFaceGate sessionId={sessionId} onUnlocked={onCleared} onManualReview={() => setStage('review')} onCancel={onCancel} />;
  }

  return (
    <div className="hirex-app-shell min-h-screen flex items-center justify-center p-4">
      <div className="hirex-card w-full max-w-md rounded-2xl p-8 text-center">
        {stage === 'loading' && (
          <p className="flex items-center justify-center gap-2 text-white/75"><Loader className="h-4 w-4 animate-spin" />Opening your exam…</p>
        )}
        {stage === 'review' && (
          <>
            <ShieldCheck className="mx-auto h-10 w-10 text-champagne" />
            <h2 className="mt-4 text-xl font-semibold text-white">Waiting for your recruiter</h2>
            <p className="mt-2 text-sm text-white/70">
              Your face check is done. The exam opens here as soon as your recruiter confirms it is you. Keep this page open.
            </p>
            <p className="mt-4 flex items-center justify-center gap-2 text-xs text-white/55"><Loader className="h-3.5 w-3.5 animate-spin" />Checking every few seconds</p>
          </>
        )}
        {stage === 'error' && <p className="text-sm text-red-300">{error}</p>}
        {stage !== 'loading' && (
          <Button onClick={onCancel} variant="outline" className="mt-6 w-full bg-transparent border-white/15 text-white/75 hover:bg-white/[.06]">
            Back to exams
          </Button>
        )}
      </div>
    </div>
  );
};

export default FaceCheckStep;
