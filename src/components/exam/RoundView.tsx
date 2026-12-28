import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { QuestionBankRow } from '@/lib/examRounds';
import { scoreAnswer } from '@/lib/examRounds';
import QuestionNavigator from './QuestionNavigator';
import EmptyRound from './EmptyRound';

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
  const t = Math.max(0, Math.floor(seconds));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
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
    return <EmptyRound section={title || 'This round'} />;
  }

  const question = questions[currentIndex];
  const isLast = currentIndex === questions.length - 1;

  return (
    <div className="hirex-app-shell min-h-screen p-4">
      <div className="max-w-6xl mx-auto py-8 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-ink">{title}</h1>
          <div className="flex items-center gap-2">
            {onAutosave && (
              <span aria-live="polite" className={`text-xs ${saveState === 'error' ? 'text-red-700' : 'text-ink/65'}`}>
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All answers saved' : saveState === 'error' ? 'Not saved: check your connection' : ''}
              </span>
            )}
            <span role="timer" aria-label={`Time left ${formatTime(timeLeft)}`} className={`sx-mono inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[.82rem] font-medium tabular-nums ${timeLeft <= 300 ? 'border-signal-red/30 bg-[#fdecee] text-[#9b1226]' : 'border-[#e4e4ea] bg-white text-ink'}`}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {formatTime(timeLeft)}
            </span>
            {/* screen readers hear the time only at the warnings, not every second */}
            <span className="sr-only" aria-live="assertive">{timeLeft === 300 ? '5 minutes left' : timeLeft === 60 ? '1 minute left' : ''}</span>
          </div>
        </div>

        <Progress value={((currentIndex + 1) / questions.length) * 100} className="h-2" />
        <p className="text-ink/65 text-sm">
          Question {currentIndex + 1} of {questions.length} {question.category ? `· ${question.category}` : ''}
          {examMode && ` · ${question.points} mark${question.points === 1 ? '' : 's'}`}
        </p>

        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <QuestionNavigator questions={questions} currentIndex={currentIndex} answers={answers} onSelect={setCurrentIndex} />
        <Card className="hirex-card">
          <CardHeader>
            <CardTitle id={`q-${question.id}`} className="whitespace-pre-wrap text-[1.15rem] font-medium leading-snug tracking-[-0.015em] text-ink">{question.prompt}</CardTitle>
          </CardHeader>
          <CardContent>
            {question.qtype === 'mcq' && question.options ? (
              <RadioGroup
                aria-labelledby={`q-${question.id}`}
                value={answers[question.id] ?? ''}
                onValueChange={(value) => setAnswer(question.id, value)}
              >
                {question.options.map((option, k) => {
                  const on = answers[question.id] === option;
                  return (
                    <Label
                      key={option}
                      htmlFor={`${question.id}-${k}`}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3.5 text-[.95rem] font-normal leading-snug text-ink transition-colors ${on ? 'border-brand bg-brand-soft' : 'border-[#e4e4ea] bg-white hover:border-[#c4cefa] hover:bg-[#f6f8ff]'}`}
                    >
                      <RadioGroupItem value={option} id={`${question.id}-${k}`} />
                      {option}
                    </Label>
                  );
                })}
              </RadioGroup>
            ) : (
              <Textarea
                aria-labelledby={`q-${question.id}`}
                value={answers[question.id] ?? ''}
                onChange={(e) => setAnswer(question.id, e.target.value)}
                placeholder={question.subtopic === 'Short answer' ? 'Type a short answer…' : 'Type your answer here...'}
                className={`${question.subtopic === 'Short answer' ? 'min-h-[70px]' : 'min-h-[160px]'} border-[#dcdce2] bg-white text-[.95rem] text-ink focus-visible:ring-brand/20`}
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
            className="lx-btn-glass rounded-full px-5"
          >
            <ChevronLeft className="w-4 h-4 mr-1" /> Previous
          </Button>
          {isLast ? (
            <Button onClick={() => finish()} className="rounded-full bg-brand px-6 text-white hover:bg-brand-deep">
              {examMode ? 'Submit exam' : 'Submit Round'}
            </Button>
          ) : (
            <Button onClick={() => setCurrentIndex((i) => i + 1)} className="lx-btn-gold rounded-full px-6">
              Next <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default RoundView;
