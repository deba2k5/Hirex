import type { QuestionBankRow } from '@/lib/examRounds';
import CodeWorkspace from './CodeWorkspace';

interface Props {
  sessionId: string;
  durationMin: number;
  questions: QuestionBankRow[];
  onSubmit: (result: { score: number; pct: number; answers: Record<string, string>; questionScores: Record<string, number> }) => void;
}

/** Coding I: problems are solved in the shared coding workspace (editor, runner, judge). */
const CodingRoundView = (props: Props) => <CodeWorkspace title="Coding I" {...props} />;

export default CodingRoundView;
