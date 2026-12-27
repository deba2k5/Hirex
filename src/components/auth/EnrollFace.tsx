import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Camera, CheckCircle, AlertCircle } from 'lucide-react';
import { apiPost } from '@/lib/api';
import { loadFaceModels, captureAveragedDescriptor, GUIDANCE_MESSAGES, type FrameQualityReason } from '@/lib/faceEngine';

interface EnrollFaceProps {
  onEnrolled: () => Promise<void> | void;
  onCancel?: () => void;
}

type Status = 'loading_models' | 'idle' | 'capturing' | 'complete' | 'error';

const SAMPLES = 5;

const EnrollFace = ({ onEnrolled, onCancel }: EnrollFaceProps) => {
  const [status, setStatus] = useState<Status>('loading_models');
  const [guidance, setGuidance] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;

        await loadFaceModels();
        if (!cancelled) setStatus('idle');
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : 'Camera access failed.');
          setStatus('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startEnrollment = async () => {
    if (!videoRef.current) return;
    setStatus('capturing');
    setProgress(0);
    setGuidance(null);

    try {
      let samplesDone = 0;
      const descriptor = await captureAveragedDescriptor(videoRef.current, {
        samples: SAMPLES,
        intervalMs: 1000,
        onGuidance: (reason: FrameQualityReason | null) => {
          if (reason === null) {
            samplesDone += 1;
            setProgress(Math.min(100, Math.round((samplesDone / SAMPLES) * 100)));
            setGuidance(null);
          } else {
            setGuidance(GUIDANCE_MESSAGES[reason]);
          }
        },
      });

      await apiPost('/api/face/enroll', { embedding: Array.from(descriptor) });

      setProgress(100);
      setStatus('complete');
      streamRef.current?.getTracks().forEach((t) => t.stop());
      setTimeout(() => onEnrolled(), 1500);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message.startsWith('quality_gate_failed')
          ? 'We could not get a clear, well-lit view of your face. Please adjust and try again.'
          : err instanceof Error
            ? err.message
            : 'Enrollment failed. Please try again.',
      );
      setStatus('error');
    }
  };

  return (
    <div className="hirex-app-shell min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-2xl hirex-card">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-2xl text-white">Register your face</CardTitle>
              <CardDescription className="text-white/75">
                This exam checks who is taking it. Look at the camera in good light; it takes a few seconds and is done once.
              </CardDescription>
            </div>
            {status === 'complete' && <Badge className="bg-green-600 text-white">COMPLETE</Badge>}
            {status === 'capturing' && <Badge className="bg-blue-500 text-white">CAPTURING</Badge>}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {status === 'capturing' && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm text-slate-300">
                <span>Capture Progress</span>
                <span>{progress}%</span>
              </div>
              <Progress value={progress} className="h-2" />
            </div>
          )}

          <div className="relative">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-64 bg-slate-700 rounded-lg object-cover"
            />
          </div>

          {guidance && (
            <div className="bg-amber-900/20 border border-amber-500/50 rounded-lg p-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <p className="text-amber-300 text-sm">{guidance}</p>
            </div>
          )}

          {status === 'error' && (
            <div className="bg-red-900/20 border border-red-500/50 rounded-lg p-3">
              <p className="text-red-300 text-sm">{errorMessage}</p>
            </div>
          )}

          {status === 'complete' ? (
            <div className="text-center space-y-3 py-4">
              <CheckCircle className="w-16 h-16 text-green-400 mx-auto" />
              <p className="text-white text-lg font-semibold">Face registered. Starting the face check...</p>
            </div>
          ) : (
            <Button
              onClick={startEnrollment}
              disabled={status === 'loading_models' || status === 'capturing'}
              className="w-full lx-btn-gold font-medium py-2 rounded-lg"
            >
              <Camera className="w-4 h-4 mr-2" />
              {status === 'loading_models'
                ? 'Loading face models...'
                : status === 'capturing'
                  ? 'Capturing...'
                  : status === 'error'
                    ? 'Retry Enrollment'
                    : 'Start Enrollment'}
            </Button>
          )}

          {onCancel && status !== 'complete' && (
            <Button onClick={onCancel} variant="outline" className="w-full bg-transparent border-white/15 text-white/75 hover:bg-white/[.06]">
              Cancel
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default EnrollFace;
