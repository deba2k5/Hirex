import { useEffect, useState } from 'react';
import { ArrowLeft, Loader } from 'lucide-react';
import { skillsApi, type SkillReport } from '@/lib/skills';
import SkillGapReport from './SkillGapReport';

/** The candidate's own skill-gap report. */
export default function SkillGapPage({ onBack, onPractice }: { onBack: () => void; onPractice: (section: string) => void }) {
  const [report, setReport] = useState<SkillReport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    skillsApi.mine().then((r) => setReport(r.report)).catch((e) => setError(e instanceof Error ? e.message : 'Could not load your report.'));
  }, []);
  return (
    <div className="hirex-app-shell min-h-screen px-4 pb-20 pt-6 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-[.85rem] text-white/60 hover:text-ivory"><ArrowLeft className="h-4 w-4" />Back</button>
        <h1 className="mt-6 text-[clamp(1.8rem,4vw,2.6rem)] font-semibold tracking-[-0.04em] text-ivory">Your skill gaps</h1>
        <p className="mt-2 max-w-2xl text-[.92rem] text-white/60">Your score in every topic across your finished assessments, with the topics to practise next. Scheduled exams count once their answer key is released.</p>
        <div className="mt-8">
          {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-signal-red/10 p-3 text-sm text-red-200">{error}</p>}
          {!report && !error && <div className="flex justify-center py-16 text-white/50"><Loader className="h-5 w-5 animate-spin" /></div>}
          {report && <SkillGapReport report={report} audience="candidate" onPractice={onPractice} />}
        </div>
      </div>
    </div>
  );
}
