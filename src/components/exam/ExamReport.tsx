import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '@/lib/api';
import { reviewsApi, type ReviewRequest } from '@/lib/reviews';
import ReviewRequestControl from './ReviewRequest';
import { ArrowRight, Download, FileText, Mic, ShieldAlert, Sparkles } from 'lucide-react';

interface TopicSummary {
  topic: string; subtopic: string; total: number; answered: number; correct: number; score: number; maxScore: number;
}
interface QuestionResult {
  id: string; round: string; prompt: string; topic: string; subtopic: string;
  answered: boolean; answer: string; correctAnswer: string | null; result: 'correct' | 'review' | 'unanswered'; score: number; maxScore: number;
  transcript?: string | null; aiScore?: number | null; aiFeedback?: string | null;
  autoScore?: number | null; reviewedScore?: number | null; reviewNote?: string;
}
interface CvProfile {
  name?: string; headline?: string; yearsExperience?: number; skills?: string[]; education?: string;
  projects?: Array<{ name?: string; tech?: string[]; summary?: string }>;
  experience?: Array<{ role?: string; company?: string; summary?: string }>;
}
interface Report {
  status: string; section: string | null; questionCount: number; answeredCount: number; unansweredCount: number;
  score: number; maxScore: number; percentage: number; durationSeconds: number | null;
  topicSummary: TopicSummary[]; questions: QuestionResult[];
  violations: Array<{ type: string; severity: string; message: string }>;
  cv?: { fileName: string | null; profile: CvProfile | null; skills: string[]; aiGenerated: boolean } | null;
  examTitle?: string | null;
  answersHidden?: boolean;
}

type Filter = 'all' | 'correct' | 'review' | 'unanswered';
const RESULT_LABEL: Record<QuestionResult['result'], string> = { correct: 'Correct', review: 'Partial / incorrect', unanswered: 'Unanswered' };
const RESULT_TONE: Record<QuestionResult['result'], string> = {
  correct: 'border-volt/40 bg-volt/10 text-volt',
  review: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber',
  unanswered: 'border-white/15 bg-white/[.04] text-white/55',
};

/** Splits an interview answer into its spoken part and submitted code ("Code (Python):\n…"). */
const splitCode = (answer: string) => {
  const m = /(?:^|\n\n)Code \(([^)]*)\):\n([\s\S]*)$/.exec(answer);
  return m ? { text: answer.slice(0, m.index).trim(), lang: m[1], code: m[2] } : { text: answer, lang: '', code: '' };
};

const barTone = (pct: number) => (pct >= 70 ? 'bg-volt' : pct >= 40 ? 'bg-signal-amber' : 'bg-signal-red');

const Panel = ({ eyebrow, title, children, className = '' }: { eyebrow: string; title: string; children: React.ReactNode; className?: string }) => (
  <section className={`report-break rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6 sm:p-8 ${className}`}>
    <p className="sx-eyebrow text-volt">{eyebrow}</p>
    <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ivory">{title}</h2>
    <div className="mt-6">{children}</div>
  </section>
);

const ScoreRing = ({ pct }: { pct: number }) => {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(237,234,227,.08)" strokeWidth="8" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="#c8ff2e" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, Math.max(0, pct)) / 100)}
          style={{ transition: 'stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div><p className="text-4xl font-semibold tracking-[-0.05em] text-ivory">{pct}<span className="text-lg text-white/40">%</span></p><p className="sx-mono text-[10px] uppercase tracking-[.2em] text-white/45">overall</p></div>
      </div>
    </div>
  );
};

const ExamReport = ({ sessionId, onContinue }: { sessionId: string; onContinue: () => void }) => {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [requests, setRequests] = useState<ReviewRequest[]>([]);

  useEffect(() => {
    apiGet<{ report: Report }>(`/api/exam/sessions/${sessionId}/report`)
      .then(({ report: result }) => setReport(result))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load the exam report.'));
    reviewsApi.mine(sessionId).then((r) => setRequests(r.requests)).catch(() => setRequests([]));
  }, [sessionId]);
  const reviewable = (q: QuestionResult) => q.answered && q.result !== 'correct' && !!report && !report.answersHidden && ['submitted', 'auto_submitted'].includes(report.status);

  const filteredQuestions = useMemo(
    () => report?.questions.filter((question) => filter === 'all' || question.result === filter) ?? [],
    [filter, report],
  );

  if (error) return <div className="w-full max-w-lg rounded-[1.4rem] border border-signal-red/40 bg-ink-900 p-6 text-signal-red">{error}</div>;
  if (!report) {
    return (
      <div className="w-full max-w-lg rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-8">
        <p className="sx-eyebrow text-volt">Report</p>
        <p className="mt-3 text-lg text-ivory">Putting your report together…</p>
        <div className="mt-5 h-1 overflow-hidden rounded-full bg-white/[.06]"><div className="h-full w-1/3 animate-pulse rounded-full bg-volt" /></div>
      </div>
    );
  }

  const timeUsed = report.durationSeconds === null ? '—' : `${Math.floor(report.durationSeconds / 60)}m ${report.durationSeconds % 60}s`;
  const counts = {
    all: report.questions.length,
    correct: report.questions.filter((q) => q.result === 'correct').length,
    review: report.questions.filter((q) => q.result === 'review').length,
    unanswered: report.questions.filter((q) => q.result === 'unanswered').length,
  };
  const profile = report.cv?.profile ?? null;
  const skills = report.cv?.skills ?? [];
  const isVoice = report.questions.some((q) => q.transcript !== undefined);

  return (
    <div className="report-print-area hirex-report w-full max-w-6xl">
      <style>{`@media print { body { background: white !important; } .report-no-print { display: none !important; } .report-print-area { max-width: none !important; color: #111827 !important; } .report-print-area * { color: #111827 !important; border-color: #d1d5db !important; background: white !important; } .report-break { break-inside: avoid; } }`}</style>

      {/* Header */}
      <header className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="sx-eyebrow text-volt">{report.section === 'scheduled' ? report.examTitle ?? 'Scheduled exam' : report.section ? report.section.replace(/_/g, ' ') : 'Assessment'} · report</p>
          <h1 className="mt-3 text-[clamp(2.4rem,5vw,4rem)] font-semibold leading-[.95] tracking-[-0.045em] text-ivory">
            How it <em>went.</em>
          </h1>
          <p className="mt-3 max-w-xl text-white/55">Score, topic coverage, every answer and the proctoring log — the same view a recruiter sees.</p>
        </div>
        <button onClick={() => window.print()} className="report-no-print lx-btn-glass inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm">
          <Download className="h-4 w-4" />Export PDF
        </button>
      </header>

      <div className="space-y-5">
        {/* Summary */}
        <section className="report-break grid gap-6 rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6 sm:p-8 md:grid-cols-[auto_1fr] md:items-center">
          <ScoreRing pct={report.percentage} />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-4">
            {[
              ['Score', `${report.score}`, `/${report.maxScore}`],
              ['Answered', `${report.answeredCount}`, `/${report.questionCount}`],
              ['Time used', timeUsed, ''],
              ['Integrity events', String(report.violations.length), ''],
            ].map(([label, value, suffix]) => (
              <div key={label} className="bg-ink-900 p-5">
                <p className="text-3xl font-semibold tracking-[-0.04em] text-ivory">{value}<span className="text-base text-white/35">{suffix}</span></p>
                <p className="sx-mono mt-1 text-[10px] uppercase tracking-[.18em] text-white/45">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CV profile */}
        {report.cv && (
          <Panel eyebrow={report.cv.aiGenerated ? 'Parsed by gpt-oss-120b' : 'Parsed from your CV'} title={profile?.name || report.cv.fileName || 'Your CV'}>
            <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
              <div className="space-y-4">
                {profile?.headline && <p className="text-lg text-white/80">{profile.headline}</p>}
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  {typeof profile?.yearsExperience === 'number' && (
                    <div className="rounded-xl border border-white/10 p-3"><dt className="sx-mono text-[10px] uppercase tracking-[.18em] text-white/40">Experience</dt><dd className="mt-1 text-ivory">{profile.yearsExperience} yrs</dd></div>
                  )}
                  {profile?.education && (
                    <div className="col-span-2 rounded-xl border border-white/10 p-3 sm:col-span-1"><dt className="sx-mono text-[10px] uppercase tracking-[.18em] text-white/40">Education</dt><dd className="mt-1 text-ivory">{profile.education}</dd></div>
                  )}
                  {report.cv.fileName && (
                    <div className="col-span-2 flex items-center gap-2 rounded-xl border border-white/10 p-3 text-white/60"><FileText className="h-4 w-4 text-volt" />{report.cv.fileName}</div>
                  )}
                </dl>
                {skills.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {skills.slice(0, 24).map((skill) => <span key={skill} className="rounded-full border border-volt/30 bg-volt/[.07] px-3 py-1 text-xs text-volt">{skill}</span>)}
                  </div>
                )}
              </div>
              <div className="space-y-3">
                {(profile?.projects ?? []).slice(0, 4).map((project, i) => (
                  <div key={`${project.name}-${i}`} className="rounded-xl border border-white/10 bg-white/[.02] p-4">
                    <p className="font-medium text-ivory">{project.name}</p>
                    {project.summary && <p className="mt-1 text-sm text-white/55">{project.summary}</p>}
                    {project.tech?.length ? <p className="sx-mono mt-2 text-[11px] text-white/40">{project.tech.join(' · ')}</p> : null}
                  </div>
                ))}
                {(profile?.experience ?? []).slice(0, 3).map((job, i) => (
                  <div key={`${job.company}-${i}`} className="rounded-xl border border-white/10 p-4">
                    <p className="text-ivory">{job.role}{job.company ? <span className="text-white/45"> · {job.company}</span> : null}</p>
                    {job.summary && <p className="mt-1 text-sm text-white/55">{job.summary}</p>}
                  </div>
                ))}
                {!profile && <p className="text-sm text-white/50">Questions were built from keywords found in the CV.</p>}
              </div>
            </div>
          </Panel>
        )}

        {/* Topics */}
        {report.topicSummary.length > 0 && (
          <Panel eyebrow="Coverage" title="Topic performance">
            <div className="space-y-5">
              {report.topicSummary.map((item) => {
                const pct = item.maxScore ? Math.round((item.score / item.maxScore) * 100) : 0;
                return (
                  <div key={`${item.topic}-${item.subtopic}`}>
                    <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm">
                      <span className="text-white/80">{item.topic} <span className="text-white/35">/ {item.subtopic}</span></span>
                      <span className="sx-mono text-xs text-white/45">{pct}% · {item.correct}/{item.total} correct · {item.answered} answered</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[.06]"><div className={`h-full rounded-full ${barTone(pct)}`} style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
          </Panel>
        )}

        {report.answersHidden && (
          <section className="rounded-[1.4rem] border border-white/10 bg-ink-900/70 p-6 text-white/60">
            The question-by-question breakdown and answer key open when the exam window closes for everyone. Your score above is final for multiple-choice questions; written answers have been marked by the AI.
          </section>
        )}

        {/* Questions */}
        {!report.answersHidden && <Panel eyebrow={isVoice ? 'Interview' : 'Answers'} title={isVoice ? 'Question by question, with transcripts' : 'Question by question'}>
          <div className="report-no-print mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Filter questions">
            {(['all', 'correct', 'review', 'unanswered'] as Filter[]).map((key) => (
              <button key={key} role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
                className={`rounded-full border px-4 py-1.5 text-sm transition ${filter === key ? 'border-volt bg-volt text-ink-950' : 'border-white/15 text-white/65 hover:border-white/35 hover:text-ivory'}`}>
                {key === 'all' ? 'All' : RESULT_LABEL[key]} <span className="opacity-60">{counts[key]}</span>
              </button>
            ))}
          </div>
          <ol className="space-y-3">
            {filteredQuestions.map((q) => {
              const n = report.questions.indexOf(q) + 1;
              return (
                <li key={q.id} className="report-break rounded-2xl border border-white/10 bg-white/[.02] p-5">
                  <div className="flex items-start gap-4">
                    <span className="sx-mono pt-0.5 text-xs text-white/35">{String(n).padStart(2, '0')}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-relaxed text-ivory">{q.prompt}</p>
                      <p className="sx-mono mt-1.5 text-[11px] text-white/40">{q.topic} · {q.subtopic} · {q.score}/{q.maxScore} pts</p>

                      {(() => {
                        const parts = splitCode(q.answer);
                        return parts.code ? (
                          <pre className="sx-mono mt-4 max-h-80 overflow-auto rounded-xl border border-white/10 bg-ink-950/80 p-4 text-[12px] leading-5 text-white/80">
                            <span className="mb-2 block text-[10px] uppercase tracking-[.18em] text-volt">{parts.lang || 'Code'}</span>{parts.code}
                          </pre>
                        ) : null;
                      })()}
                      {q.transcript ? (
                        <div className="mt-4 rounded-xl border border-white/10 bg-ink-950/60 p-4">
                          <p className="sx-mono mb-2 flex items-center gap-2 text-[10px] uppercase tracking-[.18em] text-white/45"><Mic className="h-3 w-3 text-volt" />Transcript</p>
                          <p className="text-sm leading-relaxed text-white/75">“{q.transcript}”</p>
                        </div>
                      ) : splitCode(q.answer).text ? (
                        <p className="mt-3 text-sm text-white/70"><span className="text-white/40">Your answer — </span>{splitCode(q.answer).text}</p>
                      ) : splitCode(q.answer).code ? null : q.answer ? (
                        <p className="mt-3 text-sm text-white/70"><span className="text-white/40">Your answer — </span>{q.answer}</p>
                      ) : (
                        <p className="mt-3 text-sm text-white/40">Not answered</p>
                      )}

                      {(typeof q.aiScore === 'number' || q.aiFeedback) && (
                        <div className="mt-3 flex gap-3 rounded-xl border border-volt/25 bg-volt/[.05] p-4">
                          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-volt" />
                          <div className="text-sm">
                            {typeof q.aiScore === 'number' && <p className="text-ivory">AI grade <span className="font-semibold text-volt">{q.aiScore}/10</span></p>}
                            {q.aiFeedback && <p className="mt-1 leading-relaxed text-white/65">{q.aiFeedback}</p>}
                          </div>
                        </div>
                      )}

                      {q.correctAnswer && q.result !== 'correct' && !q.transcript && (
                        <p className="mt-2 text-sm text-volt/90"><span className="text-white/40">Expected — </span>{q.correctAnswer}</p>
                      )}
                      {typeof q.reviewedScore === 'number' && (
                        <p className="mt-2 text-sm text-ivory">Reviewed by an examiner: <span className="font-semibold text-volt">{q.reviewedScore}/{q.maxScore}</span> <span className="text-white/45">(automatic mark {q.autoScore ?? 0}/{q.maxScore})</span>{q.reviewNote ? <span className="block text-white/60">{q.reviewNote}</span> : null}</p>
                      )}
                      {reviewable(q) && (
                        <ReviewRequestControl sessionId={sessionId} questionId={q.id} existing={requests.find((r) => r.questionId === q.id)} onRequested={(r) => setRequests((list) => [r, ...list])} />
                      )}
                    </div>
                    {typeof q.aiScore === 'number' ? (
                      <span className={`shrink-0 rounded-full border px-3 py-1 text-[11px] tabular-nums ${q.aiScore >= 7 ? RESULT_TONE.correct : q.aiScore >= 4 ? RESULT_TONE.review : 'border-signal-red/40 bg-signal-red/10 text-signal-red'}`}>{q.aiScore}/10</span>
                    ) : (
                      <span className={`shrink-0 rounded-full border px-3 py-1 text-[11px] ${RESULT_TONE[q.result]}`}>{RESULT_LABEL[q.result]}</span>
                    )}
                  </div>
                </li>
              );
            })}
            {filteredQuestions.length === 0 && <li className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-white/45">Nothing here.</li>}
          </ol>
        </Panel>}

        {report.violations.length > 0 && (
          <Panel eyebrow="Integrity" title="Proctoring activity">
            <ul className="divide-y divide-white/10">
              {report.violations.map((item, index) => (
                <li key={`${item.type}-${index}`} className="flex items-start gap-3 py-3 text-sm">
                  <ShieldAlert className={`mt-0.5 h-4 w-4 shrink-0 ${item.severity === 'high' ? 'text-signal-red' : 'text-signal-amber'}`} />
                  <span className="sx-mono w-40 shrink-0 text-xs text-white/45">{item.type.replace(/_/g, ' ')}</span>
                  <span className="text-white/70">{item.message}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <button onClick={onContinue} className="report-no-print lx-btn-gold group flex w-full items-center justify-center gap-2 rounded-full py-4 text-base font-medium">
          <span className="relative">Back to assessments</span><ArrowRight className="relative h-4 w-4 transition group-hover:translate-x-1" />
        </button>
      </div>
    </div>
  );
};

export default ExamReport;
