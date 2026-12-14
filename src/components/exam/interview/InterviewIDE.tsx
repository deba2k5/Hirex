import { useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { createTheme } from '@uiw/codemirror-themes';
import { tags as t } from '@lezer/highlight';
import { Loader2, Play, TerminalSquare } from 'lucide-react';
import { apiPost } from '@/lib/api';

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

const signalTheme = createTheme({
  theme: 'dark',
  settings: {
    background: '#0b0c0e',
    foreground: '#edeae3',
    caret: '#c8ff2e',
    selection: 'rgba(200,255,46,.18)',
    selectionMatch: 'rgba(200,255,46,.1)',
    lineHighlight: 'rgba(255,255,255,.03)',
    gutterBackground: '#0b0c0e',
    gutterForeground: 'rgba(237,234,227,.25)',
    gutterBorder: 'transparent',
  },
  styles: [
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.modifier], color: '#c8ff2e' },
    { tag: [t.string, t.special(t.string)], color: '#9fd3a6' },
    { tag: [t.number, t.bool, t.null], color: '#ffb547' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: 'rgba(237,234,227,.35)', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: '#7aa7ff' },
    { tag: [t.typeName, t.className, t.namespace], color: '#c3a6ff' },
    { tag: [t.operator, t.punctuation, t.bracket], color: 'rgba(237,234,227,.65)' },
  ],
});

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
    <div className="grid h-full min-h-0 gap-px overflow-hidden rounded-[1.4rem] border border-white/10 bg-white/[.06] xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.3fr)]">
      {/* problem */}
      <div className="min-h-0 overflow-y-auto bg-ink-900/90 p-6">
        <p className="sx-eyebrow text-volt">DSA · on screen</p>
        <h3 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ivory">{problem.title}</h3>
        <p className="mt-4 whitespace-pre-wrap text-[.92rem] leading-7 text-white/75">{problem.statement}</p>
        {problem.examples.map((ex, i) => (
          <div key={i} className="mt-4 rounded-xl border border-white/10 bg-black/30 p-4">
            <p className="sx-mono text-[.6rem] uppercase tracking-[.16em] text-white/40">Example {i + 1}</p>
            <p className="sx-mono mt-2 text-[.78rem] text-white/80"><span className="text-white/40">Input  </span>{ex.input}</p>
            <p className="sx-mono text-[.78rem] text-volt"><span className="text-white/40">Output </span>{ex.output}</p>
            {ex.explanation && <p className="mt-1.5 text-xs text-white/50">{ex.explanation}</p>}
          </div>
        ))}
        {problem.constraints.length > 0 && (
          <ul className="sx-mono mt-4 space-y-1 text-[.72rem] text-white/50">
            {problem.constraints.map((c) => <li key={c}>· {c}</li>)}
          </ul>
        )}
      </div>

      {/* editor */}
      <div className="flex min-h-0 flex-col bg-[#0b0c0e]">
        <div className="flex items-center justify-between gap-3 border-b border-white/[.07] px-4 py-2.5">
          <div className="flex gap-1">
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => onLanguage(l)}
                className={`sx-mono rounded-full px-3 py-1 text-[.68rem] transition ${l === language ? 'bg-volt text-ink-950' : 'text-white/55 hover:text-ivory'}`}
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
        <div className="grid gap-px border-t border-white/[.07] bg-white/[.06] sm:grid-cols-2">
          <label className="block bg-[#0b0c0e] p-3">
            <span className="sx-mono text-[.58rem] uppercase tracking-[.16em] text-white/40">Custom input (stdin)</span>
            <textarea value={stdin} onChange={(e) => setStdin(e.target.value)} rows={3} className="sx-mono mt-1.5 w-full resize-none bg-transparent text-[.75rem] text-white/80 outline-none placeholder:text-white/25" placeholder="optional" />
          </label>
          <div className="bg-[#0b0c0e] p-3">
            <p className="sx-mono flex items-center gap-1.5 text-[.58rem] uppercase tracking-[.16em] text-white/40"><TerminalSquare className="h-3 w-3" />Output{out?.timeMs != null && <span className="ml-auto normal-case tracking-normal">{out.timeMs} ms</span>}</p>
            <pre className="sx-mono mt-1.5 max-h-[84px] overflow-auto whitespace-pre-wrap text-[.75rem] text-white/80">
              {err ? <span className="text-signal-red">{err}</span> : out ? (out.compile || out.stderr ? <span className="text-signal-red">{out.compile || out.stderr}</span> : out.stdout || <span className="text-white/35">(no output) · {out.status}</span>) : <span className="text-white/25">Run your code to see output</span>}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
