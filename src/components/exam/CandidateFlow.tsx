import { useCallback, useEffect, useState } from 'react';
import { apiPost } from '@/lib/api';
import CompanySelect from './CompanySelect';
import ExamRunner from './ExamRunner';
import ExamReportsPage from './ExamReportsPage';
import ExamReport from './ExamReport';
import FaceCheckStep from './FaceCheckStep';
import SystemCheck from './SystemCheck';
import SkillGapPage from '@/components/skills/SkillGapPage';
import ConsentGate from '@/components/privacy/ConsentGate';

interface CandidateFlowProps {
  onBack: () => void;
}

type Step = 'select_company' | 'face_check' | 'exam' | 'reports' | 'report' | 'system_check' | 'skills';

/** Orchestrates company selection -> continuously-proctored exam. */
const CandidateFlow = ({ onBack }: CandidateFlowProps) => {
  const [step, setStep] = useState<Step>('select_company');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const openExam = useCallback(() => setStep('exam'), []);
  const leaveFaceCheck = useCallback(() => setStep('select_company'), []);

  // Tell the server this candidate is online, so recruiters see a live count.
  useEffect(() => {
    const ping = () => void apiPost('/api/auth/heartbeat', { page: step }).catch(() => {});
    ping();
    const t = window.setInterval(ping, 25_000);
    return () => window.clearInterval(t);
  }, [step]);

  if (step === 'select_company') {
    return (
      <CompanySelect
        onBack={onBack}
        onReports={() => setStep('reports')}
        onSystemCheck={() => setStep('system_check')}
        onSkills={() => setStep('skills')}
        onOpenReport={(id) => {
          setSessionId(id);
          setStep('report');
        }}
        onSessionReady={(id) => {
          setSessionId(id);
          setStep('face_check');
        }}
      />
    );
  }

  if (step === 'system_check') return <SystemCheck onBack={() => setStep('select_company')} />;
  if (step === 'skills') return <SkillGapPage onBack={() => setStep('select_company')} onPractice={() => setStep('select_company')} />;

  if (step === 'face_check' && sessionId) {
    // the notices come before any camera or microphone is opened
    return (
      <ConsentGate notices={['camera', 'microphone', 'recording']} onCancel={leaveFaceCheck}>
        <FaceCheckStep sessionId={sessionId} onCleared={openExam} onCancel={leaveFaceCheck} />
      </ConsentGate>
    );
  }

  if (step === 'exam' && sessionId) {
    return <ExamRunner sessionId={sessionId} onExamComplete={() => setStep('reports')} />;
  }

  if (step === 'reports') {
    return (
      <ExamReportsPage
        onSelectReport={(id) => {
          setSessionId(id);
          setStep('report');
        }}
        onBack={() => setStep('select_company')}
        onLogout={onBack}
      />
    );
  }

  if (step === 'report' && sessionId) {
    return (
      <div className="hirex-app-shell min-h-screen flex items-center justify-center p-4">
        <ExamReport sessionId={sessionId} onContinue={() => setStep('reports')} />
      </div>
    );
  }

  return null;
};

export default CandidateFlow;
