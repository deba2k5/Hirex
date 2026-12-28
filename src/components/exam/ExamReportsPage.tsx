import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { ArrowLeft, ChevronRight, FileText, Loader } from 'lucide-react';
import AppHeader, { HeaderButton } from '@/components/shell/AppHeader';

interface ReportSummary {
  sessionId: string;
  section: string | null;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  score: number | null;
  percentage: number | null;
  examTitle?: string | null;
}

const SECTION_TITLES: Record<string, string> = {
  english: 'English Communication',
  aptitude: 'Hard Aptitude',
  ai_technical: 'AI Literacy and Technical Knowledge',
  coding1: 'Coding 1',
  coding2: 'Coding 2',
  technical_interview: 'Voice-Assisted Technical Interview',
  technical: 'Technical',
  personal: 'Personal',
  hr: 'HR',
  scheduled: 'Scheduled exam',
};

interface ExamReportsPageProps {
  onSelectReport: (sessionId: string) => void;
  onBack: () => void;
  onLogout: () => void;
}

const ExamReportsPage = ({ onSelectReport, onBack, onLogout }: ExamReportsPageProps) => {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiGet<{ reports: ReportSummary[] }>('/api/exam/reports')
      .then(({ reports: result }) => setReports(result))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load exam reports.'))
      .finally(() => setLoading(false));
  }, []);

  const title = (r: ReportSummary) => (r.section === 'scheduled' && r.examTitle ? r.examTitle : SECTION_TITLES[r.section ?? ''] ?? 'Assessment');
  const tone = (pct: number) => (pct >= 70 ? 'bg-brand' : pct >= 40 ? 'bg-signal-amber-fill' : 'bg-signal-red');

  return (
    <div className="hirex-app-shell min-h-screen">
      <AppHeader section="Assessments" crumb="My reports">
        <HeaderButton onClick={onBack}><ArrowLeft className="h-3.5 w-3.5" />Sections</HeaderButton>
        <HeaderButton onClick={onLogout}>Log out</HeaderButton>
      </AppHeader>
      <main className="mx-auto max-w-4xl px-4 pb-20 pt-12 sm:px-6">
        <p className="mw-chip"><i><FileText /></i>Your results</p>
        <h1 className="mt-4 text-[2.8rem] leading-none text-ink sm:text-[3.4rem]">My exam <em>reports</em></h1>
        <p className="mt-3 max-w-xl text-ink/65">Each report belongs to one completed section. Open one to see every answer, its marks and any proctoring events.</p>

        {error && <div role="alert" className="mt-8 rounded-lg border border-signal-red/25 bg-signal-red/[.06] px-4 py-3 text-sm text-red-800">{error}</div>}
        {loading && <p className="mt-10 flex items-center gap-2 text-ink/60"><Loader className="h-4 w-4 animate-spin" />Loading reports…</p>}
        {!loading && !error && reports.length === 0 && (
          <div className="mt-10 rounded-xl border border-dashed border-[#d2d2da] bg-white p-10 text-center text-ink/70">No completed reports yet. Finish a section to see it here.</div>
        )}

        {reports.length > 0 && (
          <ul className="mt-10 overflow-hidden rounded-xl border border-[#e4e4ea] bg-white">
            {reports.map((r) => (
              <li key={r.sessionId} className="border-t border-[#ececef] first:border-t-0">
                <button type="button" onClick={() => onSelectReport(r.sessionId)} className="group grid w-full grid-cols-[1fr_auto] items-center gap-4 px-5 py-5 text-left transition-colors hover:bg-[#f6f8ff] sm:grid-cols-[1fr_9rem_7rem_auto] sm:px-6">
                  <span className="min-w-0">
                    <span className="block truncate text-[1.05rem] font-medium tracking-[-0.02em] text-ink">{title(r)}</span>
                    <span className="mt-0.5 block text-[.8rem] text-ink/55">{r.endedAt ? new Date(r.endedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Completed'}</span>
                  </span>
                  <span className="hidden sm:block">
                    {r.percentage === null ? <span className="text-[.8rem] text-ink/55">Score pending</span> : (
                      <span className="flex items-center gap-3">
                        <span className="font-display text-[1.7rem] leading-none tabular-nums text-ink">{r.percentage}%</span>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#ececf0]"><span className={`block h-full rounded-full ${tone(r.percentage)}`} style={{ width: `${Math.max(3, r.percentage)}%` }} /></span>
                      </span>
                    )}
                  </span>
                  <span className={`hidden w-fit rounded-full px-2.5 py-0.5 text-[.72rem] font-medium sm:inline-block ${r.status === 'auto_submitted' ? 'bg-[#fdf0d5] text-[#7a4b00]' : 'bg-[#e3f5ea] text-[#0f6239]'}`}>
                    {r.status === 'auto_submitted' ? 'Auto-submitted' : 'Submitted'}
                  </span>
                  <span className="flex items-center gap-2 text-[.84rem] font-medium text-brand">
                    <span className="sm:hidden">{r.percentage === null ? '' : `${r.percentage}%`}</span>
                    <span className="hidden sm:inline">View</span><ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
};

export default ExamReportsPage;
