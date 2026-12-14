import { groqEnabled, groqJson } from './groq.js';
import { PUBLIC_GENERATED, testKey } from './codeKey.js';
import { fixEscapes, normalizeOutput, runCode } from './runner.js';
import { log } from './logger.js';

/** Run async jobs with a small concurrency limit (keeps the shared Judge0 runner happy). */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

const withNl = (t) => (t.endsWith('\n') ? t : `${t}\n`);

/**
 * Hidden tests: Groq writes an independent reference solution + inputs; the reference is run to produce the expected
 * outputs, and is only trusted if it reproduces every example from the problem statement.
 */
export async function ensureTests(db, q) {
  const key = testKey(q);
  const cached = await db.collection('codeTests').findOne({ key });
  if (cached) return cached.tests ?? [];
  if (!groqEnabled()) return [];

  const examples = (q.examples ?? []).map((e) => ({ input: fixEscapes(e.input), output: fixEscapes(e.output) }));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ai = await groqJson(
        'You write correct reference solutions and test inputs for programming problems. Reply with one JSON object only.',
        `Problem: ${q.prompt}\n${q.description}\nInput format: ${q.inputFormat}\nOutput format: ${q.outputFormat}\n` +
          `Constraints: ${(q.constraints ?? []).join('; ')}\nExamples:\n${examples.map((e, i) => `#${i + 1} input:\n${e.input}\noutput:\n${e.output}`).join('\n')}\n\n` +
          `Return {"solution": "<complete Python 3 program reading stdin and printing stdout, correct and efficient>", "tests": ["<stdin text>", ...]} ` +
          `with exactly 12 tests. Tests must follow the input format exactly, stay SMALL (n at most 30) so a brute-force check is possible, ` +
          `and cover edge cases: minimum size, duplicates, all-equal values, unreachable or impossible cases, zeros, and one larger random case. ` +
          `Use \\n for line breaks inside the JSON strings.`,
        { maxTokens: 4000 },
      );
      const solution = String(ai.solution ?? '');
      const inputs = (Array.isArray(ai.tests) ? ai.tests : []).map(String).filter((t) => t.trim()).slice(0, 14);
      if (!solution || inputs.length < 3) continue;

      // the reference must reproduce every example
      const checks = await pool(examples, 3, (e) => runCode({ language: 'Python', code: solution, stdin: withNl(e.input) }));
      const trusted = checks.every((r, i) => r.ok && normalizeOutput(r.stdout) === normalizeOutput(examples[i].output));
      if (!trusted) continue;

      const runs = await pool(inputs, 3, (input) => runCode({ language: 'Python', code: solution, stdin: withNl(input) }));
      const tests = [];
      runs.forEach((r, i) => {
        if (r.ok && r.stdout.trim()) tests.push({ input: inputs[i], output: normalizeOutput(r.stdout), public: tests.length < PUBLIC_GENERATED });
      });
      if (tests.length >= 5) {
        await db.collection('codeTests').updateOne({ key }, { $set: { key, prompt: q.prompt, tests, createdAt: new Date() } }, { upsert: true });
        return tests;
      }
    } catch (err) {
      log.warn('Test generation failed', { error: String(err?.message ?? err).slice(0, 300) });
    }
  }
  return [];
}
