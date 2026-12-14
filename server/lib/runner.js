// Runs untrusted code on the public Judge0 CE service (no local execution, so nothing runs on our servers).
import { judgeDuration } from './metrics.js';

const BASE = process.env.JUDGE0_URL || 'https://ce.judge0.com';

// Judge0 CE language ids
const LANGUAGE_IDS = { Python: 71, C: 50, 'C++': 54, Java: 62 };
export const SUPPORTED = Object.keys(LANGUAGE_IDS);

/** Treat text that is a single line containing literal "\n" sequences as multi-line text (the seeded data is double-escaped). */
export function fixEscapes(text) {
  if (typeof text !== 'string') return text;
  if (!text.includes('\n') && text.includes('\\n')) return text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  return text;
}

export function normalizeOutput(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')
    .replace(/\s+$/g, '');
}

const b64 = (t) => Buffer.from(String(t ?? ''), 'utf8').toString('base64');
const unb64 = (t) => (t ? Buffer.from(t, 'base64').toString('utf8') : '');

/**
 * @returns {Promise<{ok:boolean, status:string, stdout:string, stderr:string, compile:string, timeMs:number|null}>}
 *  ok = the program compiled and exited normally.
 */
export async function runCode(args) {
  const end = judgeDuration.startTimer({ language: args.language });
  try {
    const r = await runCodeRaw(args);
    end({ outcome: r.ok ? 'ok' : /compil/i.test(r.status) ? 'compile_error' : 'runtime_error' });
    return r;
  } catch (err) {
    end({ outcome: 'error' });
    throw err;
  }
}

async function runCodeRaw({ language, code, stdin = '', timeLimit = 4 }) {
  const id = LANGUAGE_IDS[language];
  if (!id) throw new Error(`Unsupported language: ${language}`);
  const res = await fetch(`${BASE}/submissions?base64_encoded=true&wait=true`, {
    method: 'POST',
    // a self-hosted Judge0 (docker compose --profile judge0) can require a token
    headers: { 'content-type': 'application/json', ...(process.env.JUDGE0_AUTH_TOKEN ? { 'X-Auth-Token': process.env.JUDGE0_AUTH_TOKEN } : {}) },
    body: JSON.stringify({ language_id: id, source_code: b64(code), stdin: b64(stdin), cpu_time_limit: timeLimit, wall_time_limit: timeLimit * 2, memory_limit: 256000 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Runner unavailable (${res.status})`);
  const d = await res.json();
  const status = d.status?.description ?? 'Unknown';
  return {
    ok: d.status?.id === 3,
    status,
    stdout: unb64(d.stdout),
    stderr: unb64(d.stderr),
    compile: unb64(d.compile_output),
    timeMs: d.time ? Math.round(parseFloat(d.time) * 1000) : null,
  };
}

/** Wrap a bare function (the Debugging question's starter) into a runnable program that reads stdin. */
export function withHarness(language, code, question) {
  const isSliding = /longest_window|longestWindow/.test(code);
  if (question?.mode !== 'debugging' || !isSliding) return code;
  if (language === 'Python') {
    if (/input\s*\(|sys\.stdin/.test(code)) return code;
    return `${code}\n\nimport sys\n_d = sys.stdin.read().split()\n_n, _cap = int(_d[0]), int(_d[1])\nprint(longest_window([int(x) for x in _d[2:2 + _n]], _cap))\n`;
  }
  if (language === 'C') {
    if (/\bmain\s*\(/.test(code)) return code;
    return `#include <stdio.h>\n#include <stdlib.h>\n${code}\nint main(void) {\n  int n; long long cap;\n  if (scanf("%d %lld", &n, &cap) != 2) return 0;\n  long long *v = malloc(sizeof(long long) * (n > 0 ? n : 1));\n  for (int i = 0; i < n; i++) scanf("%lld", &v[i]);\n  printf("%d\\n", longestWindow(v, n, cap));\n  return 0;\n}\n`;
  }
  if (language === 'C++') {
    if (/\bmain\s*\(/.test(code)) return code;
    return `#include <bits/stdc++.h>\nusing namespace std;\n${code}\nint main() {\n  int n; long long cap;\n  cin >> n >> cap;\n  vector<long long> v(n);\n  for (auto &x : v) cin >> x;\n  cout << longestWindow(v, cap) << endl;\n  return 0;\n}\n`;
  }
  if (language === 'Java') {
    if (/public\s+static\s+void\s+main/.test(code)) return code;
    return `import java.util.*;\nimport java.io.*;\n\npublic class Main {\n${code}\n  public static void main(String[] args) throws Exception {\n    Scanner sc = new Scanner(System.in);\n    int n = sc.nextInt(); long cap = sc.nextLong();\n    long[] v = new long[n];\n    for (int i = 0; i < n; i++) v[i] = sc.nextLong();\n    System.out.println(longestWindow(v, cap));\n  }\n}\n`;
  }
  return code;
}
