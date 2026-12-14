import { fixEscapes } from './runner.js';
import { testKey } from './codeKey.js';
import { promptText } from './prompts.js';

/** Candidate-facing question rows. Answer keys never leave the server; scoring happens in routes/exam.js. */
export async function questionDtos(db, questions) {
  // real public / hidden test counts for coding problems (from the generated, validated tests)
  const counts = new Map();
  for (const q of questions.filter((x) => x.qtype === 'coding')) {
    const cached = await db.collection('codeTests').findOne({ key: testKey(q) });
    if (cached?.tests?.length) {
      const pubGen = cached.tests.filter((t) => t.public).length;
      counts.set(String(q._id), { visible: (q.examples?.length ?? 0) + pubGen, hidden: cached.tests.length - pubGen });
    }
  }
  return questions.map((q) => ({
    id: q._id.toString(),
    round: q.round,
    qtype: q.qtype,
    category: q.category ?? null,
    subtopic: q.subtopic ?? q.qtype ?? null,
    prompt: promptText(q.prompt),
    options: q.options ?? null,
    correctAnswer: null,
    points: q.points,
    passage: q.passage ?? null,
    audioText: q.audioText ?? null,
    audioUrl: q.audioUrl ?? null,
    description: q.description ?? null,
    inputFormat: q.inputFormat ?? null,
    outputFormat: q.outputFormat ?? null,
    constraints: q.constraints ?? [],
    examples: (q.examples ?? []).map((e) => ({ ...e, input: fixEscapes(e.input), output: fixEscapes(e.output) })),
    visibleTestCases: counts.get(String(q._id))?.visible ?? (q.examples?.length ?? 0),
    hiddenTestCases: counts.get(String(q._id))?.hidden ?? 0,
    supportedLanguages: q.supportedLanguages ?? [],
    starterCode: q.starterCode ? Object.fromEntries(Object.entries(q.starterCode).map(([k, v]) => [k, fixEscapes(v)])) : null,
    mode: q.mode ?? null,
    caseStudy: q.caseStudy ?? null,
    assistanceTokenLimit: q.assistanceTokenLimit ?? null,
  }));
}
