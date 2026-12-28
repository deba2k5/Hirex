import { useEffect, useState } from 'react';
import { ArrowLeft, Loader, Target } from 'lucide-react';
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
        <button onClick={onBack} className="inline-flex items-center gap-2 text-[.85rem] text-ink/70 hover:text-ink"><ArrowLeft className="h-4 w-4" />Back</button>
        <div className="mt-6"><p className="mw-chip"><i><Target /></i>Skill gaps</p></div>
        <h1 className="mt-4 text-[clamp(2.2rem,4.5vw,3.2rem)] font-light leading-[1.05] tracking-[-0.02em] text-ink">Your skill <em>gaps</em></h1>
        <p className="mt-2 max-w-2xl text-[.92rem] text-ink/70">Your score in every topic across your finished assessments, with the topics to practise next. Scheduled exams count once their answer key is released.</p>
        <div className="mt-8">
          {error && <p role="alert" className="rounded-xl border border-signal-red/30 bg-[#fdecee] p-3 text-sm text-[#9b1226]">{error}</p>}
          {!report && !error && <div className="flex justify-center py-16 text-ink/65"><Loader className="h-5 w-5 animate-spin" /></div>}
          {report && <SkillGapReport report={report} audience="candidate" onPractice={onPractice} />}
        </div>
      </div>
    </div>
  );
}
