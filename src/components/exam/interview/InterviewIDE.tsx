import { useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { Loader2, Play, TerminalSquare } from 'lucide-react';
import { apiPost } from '@/lib/api';
import { meadowEditorTheme } from '@/lib/editorTheme';

export interface InterviewProblem {
  title: string;
  statement: string;
  examples: Array<{ input: string; output: string; explanation?: string }>;
  constraints: string[];
}

export const LANGS = ['Python', 'C++', 'Java', 'C'] as const;
export type InterviewLang = (typeof LANGS)[number];
const EXT = { Python: python(), 'C++': cpp(), Java: java(), C: cpp() };
export const STARTER: Record<InterviewLang, string> = {
  Python: "def solve():\n    # Write your solution here.\n    pass\n\n\nif __name__ == '__main__':\n    solve()\n",
  'C++': '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // Write your solution here.\n    return 0;\n}\n',
  Java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // Write your solution here.\n    }\n}\n',
  C: '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here.\n    return 0;\n}\n',
};

const signalTheme = meadowEditorTheme;


interface RunResult { ok: boolean; status: string; stdout: string; stderr: string; compile: string; timeMs: number | null }

interface Props {
  problem: InterviewProblem;
  language: InterviewLang;
  onLanguage: (l: InterviewLang) => void;
  code: string;
  onCode: (c: string) => void;
}

export default function InterviewIDE({ problem, language, onLanguage, code, onCode }: Props) {
  const [stdin, setStdin] = useState('');
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState<RunResult | null>(null);
  const [err, setErr] = useState('');

  const run = async () => {
    setRunning(true);
    setErr('');
    try {
      setOut(await apiPost<RunResult>('/api/code/run', { language, code, stdin }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The code runner is unavailable.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="grid h-full min-h-0 gap-px overflow-hidden rounded-2xl border border-ink/[.12] bg-paper-100 xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.3fr)]">
      {/* problem */}
      <div className="min-h-0 overflow-y-auto bg-white/90 p-6">
        <p className="sx-eyebrow text-brand">DSA · on screen</p>
        <h3 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ink">{problem.title}</h3>
        <p className="mt-4 whitespace-pre-wrap text-[.92rem] leading-7 text-ink/80">{problem.statement}</p>
        {problem.examples.map((ex, i) => (
          <div key={i} className="mt-4 rounded-xl border border-ink/[.12] bg-paper-50 p-4">
            <p className="sx-mono text-[.6rem] uppercase tracking-[.16em] text-ink/55">Example {i + 1}</p>
            <p className="sx-mono mt-2 text-[.78rem] text-ink/85"><span className="text-ink/55">Input  </span>{ex.input}</p>
            <p className="sx-mono text-[.78rem] text-brand"><span className="text-ink/55">Output </span>{ex.output}</p>
            {ex.explanation && <p className="mt-1.5 text-xs text-ink/65">{ex.explanation}</p>}
          </div>
        ))}
        {problem.constraints.length > 0 && (
          <ul className="sx-mono mt-4 space-y-1 text-[.72rem] text-ink/65">
            {problem.constraints.map((c) => <li key={c}>· {c}</li>)}
          </ul>
        )}
      </div>

      {/* editor */}
      <div className="flex min-h-0 flex-col bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-ink/[.09] px-4 py-2.5">
          <div className="flex gap-1">
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => onLanguage(l)}
                className={`sx-mono rounded-full px-3 py-1 text-[.68rem] transition ${l === language ? 'bg-brand text-white' : 'text-ink/65 hover:text-ink'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <button onClick={run} disabled={running || !code.trim()} className="lx-btn-glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs disabled:opacity-40">
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run
          </button>
        </div>
        <div className="min-h-[240px] flex-1 overflow-auto">
          <CodeMirror value={code} onChange={onCode} extensions={[EXT[language]]} theme={signalTheme} height="100%" className="h-full text-[13px]" basicSetup={{ foldGutter: false, highlightActiveLineGutter: false }} />
        </div>
        <div className="grid gap-px border-t border-ink/[.09] bg-paper-100 sm:grid-cols-2">
          <label className="block bg-white p-3">
            <span className="sx-mono text-[.58rem] uppercase tracking-[.16em] text-ink/55">Custom input (stdin)</span>
            <textarea value={stdin} onChange={(e) => setStdin(e.target.value)} rows={3} className="sx-mono mt-1.5 w-full resize-none bg-transparent text-[.75rem] text-ink/85 outline-none placeholder:text-ink/40" placeholder="optional" />
          </label>
          <div className="bg-white p-3">
            <p className="sx-mono flex items-center gap-1.5 text-[.58rem] uppercase tracking-[.16em] text-ink/55"><TerminalSquare className="h-3 w-3" />Output{out?.timeMs != null && <span className="ml-auto normal-case tracking-normal">{out.timeMs} ms</span>}</p>
            <pre className="sx-mono mt-1.5 max-h-[84px] overflow-auto whitespace-pre-wrap text-[.75rem] text-ink/85">
              {err ? <span className="text-signal-red">{err}</span> : out ? (out.compile || out.stderr ? <span className="text-signal-red">{out.compile || out.stderr}</span> : out.stdout || <span className="text-ink/55">(no output) · {out.status}</span>) : <span className="text-ink/40">Run your code to see output</span>}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
