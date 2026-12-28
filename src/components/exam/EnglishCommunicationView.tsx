import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { Clock, Play, Square, Mic, Video } from 'lucide-react';
import { apiPost } from '@/lib/api';
import type { QuestionBankRow } from '@/lib/examRounds';
import { scoreAnswer } from '@/lib/examRounds';
import QuestionNavigator from './QuestionNavigator';
import EmptyRound from './EmptyRound';

interface EnglishCommunicationViewProps {
  sessionId: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string> }) => void;
}

const formatTime = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const EnglishCommunicationView = ({ sessionId, durationMin, questions, onSubmit }: EnglishCommunicationViewProps) => {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(Math.max(1, Math.floor(durationMin * 60)));
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxPoints = useMemo(() => questions.reduce((sum, question) => sum + question.points, 0), [questions]);

  const finish = () => {
    const score = questions.reduce((sum, question) => sum + scoreAnswer(question, answers[question.id] ?? ''), 0);
    onSubmit({ score, pct: maxPoints ? Math.round((score / maxPoints) * 100) : 0, answers });
  };

  useEffect(() => {
    if (timeLeft <= 0) {
      finish();
      return;
    }
    const timer = window.setTimeout(() => setTimeLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  useEffect(() => () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    recorderRef.current?.stop();
    window.speechSynthesis?.cancel();
  }, []);

  const speak = (question: QuestionBankRow) => {
    if (!question.audioText || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    if (playingId === question.id) {
      setPlayingId(null);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(question.audioText);
    utterance.onend = () => setPlayingId(null);
    setPlayingId(question.id);
    window.speechSynthesis.speak(utterance);
  };

  const stopRecording = (questionId: string) => {
    if (recordingId !== questionId) return;
    recorderRef.current?.stop();
  };

  const startRecording = async (question: QuestionBankRow) => {
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) return;
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    const mimeType = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find((type) => MediaRecorder.isTypeSupported(type)) ?? 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType });
    recordingChunksRef.current = [];
    recorderRef.current = recorder;
    setRecordingId(question.id);
    setRecordingSeconds(0);
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) recordingChunksRef.current.push(event.data);
    };
    recorder.onstop = async () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      stream.getTracks().forEach((track) => track.stop());
      setRecordingId(null);
      const blob = new Blob(recordingChunksRef.current, { type: mimeType });
      const mediaBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('Could not read the speaking recording.'));
        reader.readAsDataURL(blob);
      });
      await apiPost(`/api/exam/sessions/${sessionId}/speaking-recordings`, {
        questionId: question.id,
        mediaBase64,
        contentType: mimeType.split(';')[0],
      });
    };
    recorder.start();
    recordingTimerRef.current = setInterval(() => {
      setRecordingSeconds((seconds) => {
        if (seconds >= 59) {
          recorder.stop();
          return 60;
        }
        return seconds + 1;
      });
    }, 1000);
  };

  if (!questions.length) return <EmptyRound section="English Communication" />;

  return (
    <div className="hirex-app-shell min-h-screen p-4">
      <div className="max-w-6xl mx-auto py-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-[2.2rem] font-light leading-tight text-ink">English <em>communication</em></h1>
            <p className="text-ink/65 text-sm">Listening · Reading · Speaking · Grammar and sentence formation</p>
          </div>
          <span role="timer" aria-label={`Time left ${formatTime(timeLeft)}`} className={`sx-mono inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[.82rem] font-medium tabular-nums ${timeLeft <= 300 ? 'border-signal-red/30 bg-[#fdecee] text-[#9b1226]' : 'border-[#e4e4ea] bg-white text-ink'}`}><Clock className="h-3.5 w-3.5" aria-hidden="true" />{formatTime(timeLeft)}</span>
        </div>
        <Progress value={((Object.keys(answers).length) / questions.length) * 100} className="h-2" />

        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] items-start">
        <QuestionNavigator
          questions={questions}
          currentIndex={currentIndex}
          answers={answers}
          onSelect={(index) => {
            setCurrentIndex(index);
            document.getElementById(`english-question-${questions[index].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        />
        <div className="space-y-6">
        {questions.map((question, index) => (
          <Card id={`english-question-${question.id}`} key={question.id} onClick={() => setCurrentIndex(index)} className="hirex-card">
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <Badge variant="outline" className="text-ink/80 border-ink/[.16]">{question.category}</Badge>
                <span className="text-ink/55 text-sm">{index + 1} / {questions.length}</span>
              </div>
              {question.passage && <p className="text-ink/80 leading-7 bg-paper-50 rounded-lg p-4">{question.passage}</p>}
              {question.audioText && (
                <div className="rounded-lg border border-brand/20 bg-brand-soft p-4">
                  <p className="text-brand-deep text-sm mb-3">Listen to the one-minute paragraph before answering its five questions.</p>
                  {question.audioUrl ? (
                    <audio controls src={question.audioUrl} className="w-full" />
                  ) : (
                    <Button onClick={() => speak(question)} className="lx-btn-gold rounded-full px-5">
                      {playingId === question.id ? <><Square className="w-4 h-4 mr-2" /> Stop audio</> : <><Play className="w-4 h-4 mr-2" /> Play audio</>}
                    </Button>
                  )}
                </div>
              )}
              <CardTitle className="text-ink text-lg">{question.prompt}</CardTitle>
            </CardHeader>
            <CardContent>
              {question.options ? (
                <div className="grid gap-2">
                  {question.options.map((option) => (
                    <label key={option} className={`flex items-center gap-3 rounded-lg border px-4 py-3.5 cursor-pointer transition-colors ${answers[question.id] === option ? 'border-brand bg-brand-soft' : 'border-[#e4e4ea] bg-white hover:border-[#c4cefa] hover:bg-[#f6f8ff]'}`}>
                      <input type="radio" name={question.id} value={option} checked={answers[question.id] === option} onChange={() => setAnswers((prev) => ({ ...prev, [question.id]: option }))} />
                      <span className="text-[.95rem] text-ink">{option}</span>
                    </label>
                  ))}
                  </div>
              ) : question.category === 'Speaking' ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-ink/80 text-sm"><Video className="w-4 h-4 text-signal-red" /> Record a 60-second video response. It will be stored for admin review.</div>
                  <Button onClick={() => recordingId === question.id ? stopRecording(question.id) : startRecording(question)} className={recordingId === question.id ? 'rounded-full bg-signal-red px-5 text-white hover:bg-[#a51f1f]' : 'lx-btn-gold rounded-full px-5'}>
                    <Mic className="w-4 h-4 mr-2" /> {recordingId === question.id ? `Stop recording (${recordingSeconds}s)` : 'Start 60-second recording'}
                  </Button>
                  <Textarea value={answers[question.id] ?? ''} onChange={(event) => setAnswers((prev) => ({ ...prev, [question.id]: event.target.value }))} placeholder="Optional transcript..." className="min-h-[100px] bg-white border-[#dcdce2] text-ink" />
                </div>
              ) : (
                <Textarea value={answers[question.id] ?? ''} onChange={(event) => setAnswers((prev) => ({ ...prev, [question.id]: event.target.value }))} placeholder="Type your answer here..." className="min-h-[140px] bg-white border-[#dcdce2] text-ink" />
              )}
            </CardContent>
          </Card>
        ))}

        <Button onClick={finish} className="h-12 w-full rounded-full bg-brand text-white hover:bg-brand-deep">Submit English communication</Button>
      </div>
      </div>
      </div>
    </div>
  );
};

export default EnglishCommunicationView;
