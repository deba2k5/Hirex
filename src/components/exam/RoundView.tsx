import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { QuestionBankRow } from '@/lib/examRounds';
import { scoreAnswer } from '@/lib/examRounds';
import QuestionNavigator from './QuestionNavigator';

interface RoundViewProps {
  title: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string> }) => void;
  /** answers already saved on the server (rejoining a scheduled exam) */
  initialAnswers?: Record<string, string>;
  /** called a few seconds after the candidate stops typing; resolves when saved */
  onAutosave?: (answers: Record<string, string>) => Promise<void>;
  /** show each question's marks and ask before submitting with unanswered questions */
  examMode?: boolean;
}

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

/** Shared question-navigation + timer UI for Technical/Personal/HR rounds — question shape differs, structure doesn't. */
const RoundView = ({ title, durationMin, questions, onSubmit, initialAnswers, onAutosave, examMode = false }: RoundViewProps) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers ?? {});
  const [timeLeft, setTimeLeft] = useState(Math.max(1, Math.floor(durationMin * 60)));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const dirty = useRef(false);
  const finished = useRef(false);

  // autosave: a few seconds after the last change, so a dropped connection or closed tab loses almost nothing
  useEffect(() => {
    if (!onAutosave || !dirty.current) return;
    const t = setTimeout(() => {
      setSaveState('saving');
      onAutosave(answers).then(() => setSaveState('saved')).catch(() => setSaveState('error'));
    }, 2500);
    return () => clearTimeout(t);
  }, [answers, onAutosave]);
  const setAnswer = (id: string, value: string) => {
    dirty.current = true;
    setAnswers((prev) => ({ ...prev, [id]: value }));
  };

  const maxPoints = useMemo(() => questions.reduce((sum, q) => sum + q.points, 0), [questions]);

  const finish = (auto = false) => {
    if (finished.current) return;
    if (!auto && examMode) {
      const open = questions.filter((q) => !(answers[q.id] ?? '').trim()).length;
      if (open && !window.confirm(`${open} question${open === 1 ? ' is' : 's are'} unanswered. Submit the exam anyway?`)) return;
      if (!open && !window.confirm('Submit the exam? You cannot change your answers afterwards.')) return;
    }
    finished.current = true;
    let score = 0;
    for (const q of questions) score += scoreAnswer(q, answers[q.id] ?? '');
    const pct = maxPoints > 0 ? Math.round((score / maxPoints) * 100) : 0;
    onSubmit({ score, pct, answers });
  };

  useEffect(() => {
    if (timeLeft <= 0) {
      finish(true);
      return;
    }
    const timer = setTimeout(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  if (questions.length === 0) {
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center">
        <p className="text-white">No questions configured for this round yet.</p>
      </div>
    );
  }

  const question = questions[currentIndex];
  const isLast = currentIndex === questions.length - 1;

  return (
    <div className="hirex-app-shell min-h-screen p-4">
      <div className="max-w-6xl mx-auto py-8 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">{title}</h1>
          <div className="flex items-center gap-2">
            {onAutosave && (
              <span aria-live="polite" className={`text-xs ${saveState === 'error' ? 'text-red-300' : 'text-white/55'}`}>
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All answers saved' : saveState === 'error' ? 'Not saved: check your connection' : ''}
              </span>
            )}
            <Badge role="timer" aria-label={`Time left ${formatTime(timeLeft)}`} className={`flex items-center gap-1 ${timeLeft <= 300 ? 'bg-red-600/80 text-white' : 'bg-white/[.06] text-white'}`}>
              <Clock className="w-3 h-3" aria-hidden="true" /> {formatTime(timeLeft)}
            </Badge>
            {/* screen readers hear the time only at the warnings, not every second */}
            <span className="sr-only" aria-live="assertive">{timeLeft === 300 ? '5 minutes left' : timeLeft === 60 ? '1 minute left' : ''}</span>
          </div>
        </div>

        <Progress value={((currentIndex + 1) / questions.length) * 100} className="h-2" />
        <p className="text-white/55 text-sm">
          Question {currentIndex + 1} of {questions.length} {question.category ? `· ${question.category}` : ''}
          {examMode && ` · ${question.points} mark${question.points === 1 ? '' : 's'}`}
        </p>

        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <QuestionNavigator questions={questions} currentIndex={currentIndex} answers={answers} onSelect={setCurrentIndex} />
        <Card className="hirex-card">
          <CardHeader>
            <CardTitle id={`q-${question.id}`} className="text-white text-lg whitespace-pre-wrap">{question.prompt}</CardTitle>
          </CardHeader>
          <CardContent>
            {question.qtype === 'mcq' && question.options ? (
              <RadioGroup
                aria-labelledby={`q-${question.id}`}
                value={answers[question.id] ?? ''}
                onValueChange={(value) => setAnswer(question.id, value)}
              >
                {question.options.map((option, k) => (
                  <div key={option} className="flex items-center space-x-2 py-1">
                    <RadioGroupItem value={option} id={`${question.id}-${k}`} />
                    <Label htmlFor={`${question.id}-${k}`} className="text-white/75">{option}</Label>
                  </div>
                ))}
              </RadioGroup>
            ) : (
              <Textarea
                aria-labelledby={`q-${question.id}`}
                value={answers[question.id] ?? ''}
                onChange={(e) => setAnswer(question.id, e.target.value)}
                placeholder={question.subtopic === 'Short answer' ? 'Type a short answer…' : 'Type your answer here...'}
                className={`${question.subtopic === 'Short answer' ? 'min-h-[70px]' : 'min-h-[160px]'} bg-white/[.06] border-white/15 text-white`}
              />
            )}
          </CardContent>
        </Card>
        </div>

        <div className="flex justify-between">
          <Button
            variant="outline"
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex((i) => i - 1)}
            className="bg-transparent border-white/15 text-white/75 hover:bg-white/[.06]"
          >
            <ChevronLeft className="w-4 h-4 mr-1" /> Previous
          </Button>
          {isLast ? (
            <Button onClick={() => finish()} className="bg-green-600 hover:bg-green-700 text-white">
              {examMode ? 'Submit exam' : 'Submit Round'}
            </Button>
          ) : (
            <Button onClick={() => setCurrentIndex((i) => i + 1)} className="lx-btn-gold">
              Next <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default RoundView;
