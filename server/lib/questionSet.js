// Per-session question sets.
// Every attempt draws its own questions: questions this candidate has not seen yet come first, the rest are
// questions seen longest ago. When a section runs short of unseen questions, gpt-oss-120b writes new ones. They are
// checked before use: an independent model call has to agree on MCQ answer keys, and coding problems must survive
// an independently written reference solution. Accepted questions join the shared pool, so it grows over time.
import { groqEnabled, groqJson } from './groq.js';
import { ensureTests, pool } from './codeTests.js';
import { normalizeOutput, runCode } from './runner.js';
import { generationQueue, questionGeneration, questionGenerationDuration } from './metrics.js';
import { log } from './logger.js';

const LANGS = ['Python', 'C++', 'Java', 'C'];

/* ----------------------------------------------------------------- plan */

function slotKind(round, q) {
  if (round === 'coding1') return 'coding';
  if (round === 'coding2') return q.mode === 'debugging' ? 'debugging' : 'ai_assisted';
  const c = String(q.category ?? '');
  if (q.qtype === 'behavioral' || /speak/i.test(c)) return 'speaking';
  if (/reading/i.test(c)) return 'reading';
  if (/listening/i.test(c)) return 'listening';
  return 'mcq';
}

const COUNT_BY_CATEGORY = [
  [/aptitude/i, 20],
  [/ai literacy/i, 10],
  [/technical knowledge/i, 10],
  [/grammar/i, 10],
  [/speak/i, 2],
];

/** Slots of a round: {key, kind, category, mode, count, docs}. Order follows the pool's own order. */
function planSlots(round, docs) {
  const slots = new Map();
  for (const q of docs) {
    const kind = slotKind(round, q);
    const key = round === 'coding1' ? 'coding' : round === 'coding2' ? kind : `${kind}::${q.category ?? ''}`;
    if (!slots.has(key)) slots.set(key, { key, kind, category: q.category ?? null, mode: q.mode ?? null, docs: [] });
    slots.get(key).docs.push(q);
  }
  for (const s of slots.values()) {
    if (s.kind === 'reading' || s.kind === 'listening') s.count = 1; // one passage with all its questions
    else if (round === 'coding1') s.count = 2;
    else if (round === 'coding2') s.count = 1;
    else s.count = COUNT_BY_CATEGORY.find(([re]) => re.test(String(s.category)))?.[1] ?? Math.max(1, Math.ceil(s.docs.length * 0.6));
  }
  return [...slots.values()];
}

const unitKey = (q, kind) => (kind === 'reading' ? `p:${q.passage}` : kind === 'listening' ? `a:${q.audioText}` : `q:${q._id}`);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Units (a passage with its questions counts as one unit), unseen ones shuffled first, then the longest-ago seen. */
function rankUnits(slot, seen) {
  const units = new Map();
  for (const q of slot.docs) {
    const k = unitKey(q, slot.kind);
    if (!units.has(k)) units.set(k, { docs: [], seenAt: null });
    const u = units.get(k);
    u.docs.push(q);
    const at = seen.get(String(q._id));
    if (at && (!u.seenAt || at > u.seenAt)) u.seenAt = at;
  }
  const all = [...units.values()];
  const unseen = shuffle(all.filter((u) => !u.seenAt));
  // a little shuffle among seen units so two equally old ones do not always come in the same order
  const seenUnits = shuffle(all.filter((u) => u.seenAt)).sort((a, b) => a.seenAt - b.seenAt);
  const byUnit = slot.kind === 'reading' || slot.kind === 'listening';
  return { unseen, seen: seenUnits, unseenCount: byUnit ? unseen.length : unseen.reduce((n, u) => n + u.docs.length, 0) };
}

function pick(slot, ranked) {
  if (slot.kind === 'reading' || slot.kind === 'listening') {
    return [...ranked.unseen, ...ranked.seen].slice(0, slot.count).flatMap((u) => u.docs);
  }
  const out = [];
  const categories = new Set();
  const take = (u) => {
    out.push(...u.docs);
    if (u.docs[0]?.category) categories.add(u.docs[0].category);
  };
  // coding1: prefer two different topics
  const ordered = [...ranked.unseen, ...ranked.seen];
  if (slot.kind === 'coding') {
    for (const u of ordered) {
      if (out.length >= slot.count) break;
      if (!categories.has(u.docs[0].category)) take(u);
    }
  }
  for (const u of ordered) {
    if (out.length >= slot.count) break;
    if (!out.includes(u.docs[0])) take(u);
  }
  return out;
}

/** questionId -> when this candidate last saw it (any earlier attempt of the same section). */
async function seenMap(db, session) {
  const section = session.section ?? session.currentRound;
  const prev = await db.collection('examSessions')
    .find({ userId: session.userId, _id: { $ne: session._id }, $or: [{ section }, { currentRound: section }] })
    .project({ questionIds: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(60).toArray();
  const map = new Map();
  const mark = (id, at) => {
    const k = String(id);
    if (!map.has(k) || map.get(k) < at) map.set(k, at);
  };
  for (const s of prev) for (const id of s.questionIds ?? []) mark(id, s.createdAt ?? new Date(0));
  // attempts from before per-session sets existed: whatever they answered counts as seen
  const when = new Map(prev.map((s) => [String(s._id), s.createdAt ?? new Date(0)]));
  const answered = await db.collection('examResponses').find({ sessionId: { $in: prev.map((s) => s._id) } }).project({ questionId: 1, sessionId: 1 }).toArray();
  for (const r of answered) mark(r.questionId, when.get(String(r.sessionId)));
  return map;
}

/* ----------------------------------------------------------------- generation: MCQ */

const clean = (s) => String(s ?? '').trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function sampleText(slot, n = 3) {
  return shuffle(slot.docs).slice(0, n).map((q) => {
    const opts = (q.options ?? []).map((o, i) => `${'ABCD'[i]}) ${o}`).join('  ');
    return `- ${clean(q.prompt)}\n  ${opts}\n  Answer: ${q.correctAnswer}`;
  }).join('\n');
}

function avoidText(slot, n = 50) {
  return slot.docs.slice(-n).map((q) => `- ${clean(q.prompt).slice(0, 140)}`).join('\n');
}

/** An independent call answers the questions; only those it agrees on are kept. */
async function verifyMcqs(items, { reasoning, context = '' }) {
  if (!items.length) return [];
  const ai = await groqJson(
    'You are a careful exam checker. Work out each answer yourself. Reply with one JSON object only.',
    `${context ? `${context}\n\n` : ''}Answer every multiple-choice question. Return {"answers":[{"n":<question number>,"choice":"A"|"B"|"C"|"D"|"NONE"}]} ` +
      `- use NONE when no option is correct or more than one is.\n\n` +
      items.map((q, i) => `${i + 1}. ${q.prompt}\n${q.options.map((o, j) => `${'ABCD'[j]}) ${o}`).join('\n')}`).join('\n\n'),
    { maxTokens: 3500, reasoning },
  );
  const byN = new Map((Array.isArray(ai.answers) ? ai.answers : []).map((a) => [Number(a.n), String(a.choice ?? '').trim().toUpperCase()]));
  return items.filter((q, i) => byN.get(i + 1) === 'ABCD'[q.options.indexOf(q.correctAnswer)]);
}

function readMcqs(list) {
  const out = [];
  for (const q of Array.isArray(list) ? list : []) {
    const options = (Array.isArray(q.options) ? q.options : []).map(clean).filter(Boolean);
    const idx = 'ABCD'.indexOf(String(q.answer ?? '').trim().toUpperCase().charAt(0));
    if (!clean(q.prompt) || options.length !== 4 || new Set(options.map(norm)).size !== 4 || idx < 0) continue;
    out.push({ prompt: clean(q.prompt), options, correctAnswer: options[idx] });
  }
  return out;
}

const MCQ_BRIEF = {
  aptitude: 'quantitative and logical aptitude for campus placement tests (percentages, ratios, time and work, speed and distance, profit and loss, probability, permutations, series, data sufficiency, syllogisms). Every question needs one exact numeric or logical answer.',
  ai_technical: 'AI literacy (ML basics, LLMs, prompting, evaluation, bias, responsible AI) or core computer science knowledge (OS, networks, DBMS, OOP, data structures, web, cloud) as named by the category.',
  english: 'English grammar, vocabulary and sentence formation (tenses, articles, prepositions, subject-verb agreement, error spotting, sentence correction, synonyms in context).',
};

async function generateMcqs(slot, round, n) {
  const reasoning = round === 'aptitude' ? 'medium' : 'low';
  const ai = await groqJson(
    'You write original, unambiguous multiple-choice exam questions. Reply with one JSON object only.',
    `Write ${n} NEW questions for the "${slot.category}" category: ${MCQ_BRIEF[round] ?? MCQ_BRIEF.ai_technical}\n` +
      `Match the difficulty and style of these examples:\n${sampleText(slot)}\n\n` +
      `Do not repeat or lightly reword any of these existing questions:\n${avoidText(slot)}\n\n` +
      `Rules: exactly 4 options, exactly one correct, plausible distractors, no "all of the above", vary the position of the correct option. ` +
      `Return {"questions":[{"prompt":"...","options":["...","...","...","..."],"answer":"A"|"B"|"C"|"D"}]}`,
    { maxTokens: 4500, reasoning },
  );
  const fresh = readMcqs(ai.questions);
  return verifyMcqs(fresh, { reasoning });
}

async function generateComprehension(slot, kind, perUnit = 5) {
  const listening = kind === 'listening';
  const ai = await groqJson(
    'You write original English comprehension exercises for placement tests. Reply with one JSON object only.',
    `Write one NEW ${listening ? 'listening passage (spoken aloud to the candidate, 90-130 words, plain sentences)' : 'reading passage (180-260 words, two short paragraphs)'} ` +
      `on a fresh everyday, workplace, science or civic topic, then ${perUnit} questions about it (main idea, detail, inference, vocabulary in context, purpose).\n` +
      `Avoid these topics already used:\n${[...new Set(slot.docs.map((q) => clean(listening ? q.audioText : q.passage).slice(0, 80)))].map((t) => `- ${t}`).join('\n')}\n\n` +
      `Rules: exactly 4 options, one correct, answerable only from the passage. ` +
      `Return {"passage":"...","questions":[{"prompt":"...","options":["...","...","...","..."],"answer":"A"|"B"|"C"|"D"}]}`,
    { maxTokens: 3500, reasoning: 'low' },
  );
  const passage = clean(ai.passage);
  if (passage.length < 200) return [];
  const verified = await verifyMcqs(readMcqs(ai.questions), { reasoning: 'low', context: `Passage:\n${passage}` });
  if (verified.length < Math.min(3, perUnit)) return [];
  return verified.map((q) => ({ ...q, passage: listening ? null : passage, audioText: listening ? passage : null }));
}

async function generateSpeaking(slot, n) {
  const ai = await groqJson(
    'You write spoken-English interview prompts for placement tests. Reply with one JSON object only.',
    `Write ${n} NEW speaking prompts like these:\n${slot.docs.slice(0, 3).map((q) => `- ${clean(q.prompt)}`).join('\n')}\n` +
      `Avoid these:\n${avoidText(slot, 30)}\n` +
      `Each prompt asks the candidate to talk for about a minute about a real experience or opinion and says what a good answer covers. ` +
      `Start each prompt with "Speaking response: ". For each also give "keywords": 5-8 lowercase words a strong answer would use. ` +
      `Return {"prompts":[{"prompt":"...","keywords":"..."}]}`,
    { maxTokens: 2500, reasoning: 'low' },
  );
  return (Array.isArray(ai.prompts) ? ai.prompts : [])
    .filter((p) => clean(p.prompt).length > 30)
    .slice(0, n)
    .map((p) => ({ prompt: clean(p.prompt).startsWith('Speaking response:') ? clean(p.prompt) : `Speaking response: ${clean(p.prompt)}`, correctAnswer: clean(p.keywords) || 'clear structured response example result' }));
}

/* ----------------------------------------------------------------- generation: coding */

const TOPICS = [
  'Sliding Window', 'Two Pointers', 'Prefix Sums', 'Binary Search on the Answer', 'Greedy', 'Heaps / Priority Queue',
  'Hashing', 'Monotonic Stack', 'Graphs · BFS', 'Graphs · Shortest Paths', 'Union-Find', 'Dynamic Programming',
  'Intervals', 'Trees', 'Grid BFS', 'Topological Sort', 'Bit Manipulation', 'Matrix Prefix Sums',
];

const SKELETON = {
  Python: 'import sys\n\ndef solve():\n    data = sys.stdin.read().split()\n    # Read the input, solve the problem and print the answer.\n\nif __name__ == "__main__":\n    solve()\n',
  'C++': '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Read the input, solve the problem and print the answer.\n    return 0;\n}\n',
  Java: 'import java.io.*;\nimport java.util.*;\n\npublic class Main {\n    public static void main(String[] args) throws Exception {\n        // Read the input, solve the problem and print the answer.\n    }\n}\n',
  C: '#include <stdio.h>\n#include <stdlib.h>\n\nint main(void) {\n    // Read the input, solve the problem and print the answer.\n    return 0;\n}\n',
};

const withNl = (t) => (t.endsWith('\n') ? t : `${t}\n`);

async function generateCoding(slot, kind, avoidCategories) {
  const topics = shuffle(TOPICS);
  const topic = topics.find((t) => !avoidCategories.has(t)) ?? topics[0];
  const debugging = kind === 'debugging';
  const assisted = kind === 'ai_assisted';
  const ai = await groqJson(
    'You are a senior problem setter for a hiring platform. You write original, well-specified programming problems with correct solutions. Reply with one JSON object only.',
    `Write one NEW medium-difficulty problem on the topic "${topic}", framed as a realistic engineering scenario (logistics, monitoring, payments, scheduling, networks, games...).\n` +
      `It must not resemble these existing problems:\n${slot.docs.map((q) => `- ${q.prompt}: ${clean(q.description).slice(0, 120)}`).join('\n') || '- (none)'}\n\n` +
      `Input is read from stdin and output printed to stdout, both plain integers/strings, one answer. Keep the statement precise: say exactly what to print in edge cases.\n` +
      (assisted ? 'The candidate may chat with an AI assistant while solving, so make it a meaty problem that rewards discussing the approach.\n' : '') +
      `Return {"title":"...","description":"<the problem statement, 2-4 sentences>","caseStudy":"<one sentence on why this matters in production>",` +
      `"inputFormat":"...","outputFormat":"...","constraints":["..."],"examples":[{"input":"<stdin>","explanation":"..."}],` +
      `"solution":"<complete, correct, efficient Python 3 program>","approach":"<expected approach and complexity in one sentence>"` +
      `}. Give 3 small examples. Use \\n for line breaks inside JSON strings.`,
    { maxTokens: 5000, reasoning: 'medium' },
  );

  const solution = String(ai.solution ?? '');
  const inputs = (Array.isArray(ai.examples) ? ai.examples : []).map((e) => ({ input: String(e?.input ?? '').trim(), explanation: clean(e?.explanation) })).filter((e) => e.input).slice(0, 3);
  if (!clean(ai.title) || !clean(ai.description) || !solution || inputs.length < 2) return null;

  // the example outputs come from running the reference program
  const runs = await pool(inputs, 3, (e) => runCode({ language: 'Python', code: solution, stdin: withNl(e.input) }));
  if (!runs.every((r) => r.ok && r.stdout.trim())) return null;
  const examples = inputs.map((e, i) => ({ input: e.input, output: normalizeOutput(runs[i].stdout), explanation: e.explanation }));

  const category = debugging ? `Debugging · ${topic}` : assisted ? `AI-Assisted · ${topic}` : `DSA · ${topic}`;
  const doc = {
    qtype: 'coding',
    category,
    ...(slot.mode ? { mode: slot.mode } : {}),
    prompt: debugging ? `Debug: ${clean(ai.title)}` : clean(ai.title),
    description: debugging
      ? `${clean(ai.description)} The program below is supposed to solve this but gives wrong answers on some inputs. Find and fix the bug(s), then submit the corrected program.`
      : assisted
        ? `${clean(ai.description)} You may use the AI assistant to discuss algorithms, edge cases or implementation ideas, but you must write and submit the final code.`
        : clean(ai.description),
    caseStudy: clean(ai.caseStudy) || null,
    inputFormat: clean(ai.inputFormat),
    outputFormat: clean(ai.outputFormat),
    constraints: (Array.isArray(ai.constraints) ? ai.constraints : []).map(clean).filter(Boolean).slice(0, 8),
    examples,
    supportedLanguages: [...LANGS],
    starterCode: { ...SKELETON },
    correctAnswer: clean(ai.approach) || 'See the reference approach.',
    points: 50,
    ...(assisted ? { assistanceTokenLimit: 2000 } : {}),
  };

  // an independently written solution has to reproduce the examples; it also produces the hidden tests
  const tests = await ensureTests(slot.db, doc);
  if (tests.length < 5) return null;
  // ...and the two solutions must agree on the generated tests too
  const agree = await pool(tests.slice(0, 5), 3, (t) => runCode({ language: 'Python', code: solution, stdin: withNl(t.input) }));
  if (!agree.every((r, i) => r.ok && normalizeOutput(r.stdout) === tests[i].output)) return null;

  if (debugging) {
    const cases = [...examples, ...tests.slice(0, 5)];
    const bug = await groqJson(
      'You write debugging exercises for programming interviews. Reply with one JSON object only.',
      `Problem: ${doc.prompt}\n${clean(ai.description)}\nInput format: ${doc.inputFormat}\nOutput format: ${doc.outputFormat}\n\nCorrect Python solution:\n${solution}\n\n` +
        'Write the same algorithm as a complete program (reads stdin, prints stdout) in Python, C++, Java (public class Main) and C, ' +
        'each with the SAME 1-2 subtle logic bugs (off-by-one, wrong comparison, wrong initial value, a missed edge case). ' +
        'Each program must compile, keep the exact input/output format, pass some inputs and give a wrong answer on others. Do not mark or comment the bugs. ' +
        'Return {"buggy":{"Python":"...","C++":"...","Java":"...","C":"..."},"fix":"<what the bug is and how to fix it, one sentence>"}. Use \\n for line breaks.',
      { maxTokens: 5000, reasoning: 'low' },
    );
    if (clean(bug.fix)) doc.correctAnswer = clean(bug.fix);
    const buggy = bug.buggy && typeof bug.buggy === 'object' ? bug.buggy : {};
    const kept = {};
    await Promise.all(LANGS.map(async (lang) => {
      const code = String(buggy[lang] ?? '');
      if (!code.trim()) return;
      const out = await pool(cases, 2, (c) => runCode({ language: lang, code, stdin: withNl(c.input) }));
      if (out.some((r) => /compil/i.test(r.status))) return;
      const wrong = out.filter((r, i) => !(r.ok && normalizeOutput(r.stdout) === normalizeOutput(cases[i].output))).length;
      // the bug has to show, but the program must still be "almost right"
      if (wrong >= 1 && wrong < cases.length) kept[lang] = code;
    }));
    if (!kept.Python) return null;
    doc.starterCode = kept;
    doc.supportedLanguages = LANGS.filter((l) => kept[l]);
  }
  return doc;
}

/* ----------------------------------------------------------------- generation driver */

const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

/** Generate new questions for a slot and store them in the shared pool. Returns the inserted docs. */
async function topUp(db, session, round, slot, missing, avoidCategories) {
  const startedAt = Date.now();
  const base = { companyId: session.companyId, round, generated: true, createdAt: new Date() };
  let made = [];
  try {
    if (slot.kind === 'mcq') {
      const want = Math.min(missing + 3, 16);
      const parts = [];
      // one batch at a time keeps each request inside the token-per-minute limit
      for (let left = want; left > 0; left -= 8) parts.push(await generateMcqs(slot, round, Math.min(8, left)).catch(() => []));
      made = parts.flat().map((q) => ({ ...base, qtype: 'mcq', category: slot.category, prompt: q.prompt, options: q.options, correctAnswer: q.correctAnswer, points: 1 }));
    } else if (slot.kind === 'reading' || slot.kind === 'listening') {
      const units = Math.max(1, missing);
      const parts = await Promise.all(Array.from({ length: units }, () => generateComprehension(slot, slot.kind).catch(() => [])));
      made = parts.flat().map((q) => ({ ...base, qtype: 'mcq', category: slot.category, prompt: q.prompt, options: q.options, correctAnswer: q.correctAnswer, points: 1, passage: q.passage, audioText: q.audioText }));
    } else if (slot.kind === 'speaking') {
      const sample = slot.docs[0] ?? {};
      made = (await generateSpeaking(slot, Math.max(missing, 2))).map((q) => ({ ...base, qtype: 'behavioral', category: slot.category, subtopic: sample.subtopic, prompt: q.prompt, correctAnswer: q.correctAnswer, points: sample.points ?? 5 }));
    } else {
      // one problem at a time, two tries each: a problem that fails any check is thrown away
      const avoid = new Set(avoidCategories);
      for (let tries = 0; made.length < missing && tries < missing + 2; tries++) {
        const doc = await generateCoding({ ...slot, db, docs: [...slot.docs, ...made] }, slot.kind, avoid).catch((err) => {
          log.warn('problem generation failed', { round, kind: slot.kind, error: String(err?.message ?? err).slice(0, 200) });
          return null;
        });
        if (doc) {
          made.push({ ...base, ...doc });
          avoid.add(doc.category.replace(/^[^·]*·\s*/, ''));
        }
      }
    }
  } catch (err) {
    questionGeneration.inc({ round, kind: slot.kind, outcome: 'error' });
    log.warn('question generation failed', { round, category: slot.category, error: String(err?.message ?? err).slice(0, 200) });
  }
  // never store a near-duplicate of a question already in the pool
  const existing = new Set(slot.docs.map((q) => norm(q.prompt)));
  made = made.filter((q) => {
    const k = norm(q.prompt) + (q.passage || q.audioText ? `|${norm(q.passage || q.audioText).slice(0, 60)}` : '');
    const plain = norm(q.prompt);
    if (existing.has(k) || (!q.passage && !q.audioText && existing.has(plain))) return false;
    existing.add(k);
    return true;
  });
  questionGenerationDuration.observe({ round, kind: slot.kind }, (Date.now() - startedAt) / 1000);
  questionGeneration.inc({ round, kind: slot.kind, outcome: made.length ? 'batch_ok' : 'batch_empty' });
  if (made.length) questionGeneration.inc({ round, kind: slot.kind, outcome: 'questions' }, made.length);
  log.info('questions generated', { round, category: slot.category ?? slot.kind, made: made.length, wanted: missing, seconds: Math.round((Date.now() - startedAt) / 100) / 10 });
  if (made.length) {
    const { insertedIds } = await db.collection('questionBank').insertMany(made);
    made.forEach((q, i) => { q._id = insertedIds[i]; });
  }
  return made;
}

// Groq's token-per-minute limit is shared by everyone: generation jobs run one at a time.
let genChain = Promise.resolve();
let queued = 0;
function serial(job) {
  queued++;
  generationQueue.set(queued);
  const run = genChain.then(job, job).finally(() => {
    queued--;
    generationQueue.set(queued);
  });
  genChain = run.catch(() => {});
  return run;
}

const GEN_BUDGET_MS = { mcq: 75_000, reading: 75_000, listening: 75_000, speaking: 75_000, coding: 170_000, ai_assisted: 170_000, debugging: 200_000 };
const inflight = new Map();

async function buildSet(db, session, round) {
  const docs = await db.collection('questionBank').find({ companyId: session.companyId, round, sessionId: { $exists: false } }).sort({ _id: 1 }).toArray();
  if (!docs.length) return [];
  const seen = await seenMap(db, session);
  const seenCategories = new Set(docs.filter((q) => seen.has(String(q._id))).map((q) => String(q.category ?? '').replace(/^[^·]*·\s*/, '')));
  const slots = planSlots(round, docs);
  // QUESTION_GENERATION=off: serve only from the existing pool (e.g. during a load test, or after pre-filling before a big drive)
  const canGenerate = groqEnabled() && process.env.QUESTION_GENERATION !== 'off';

  const chosen = await Promise.all(slots.map(async (slot) => {
    let ranked = rankUnits(slot, seen);
    const missing = slot.count - ranked.unseenCount;
    if (missing > 0 && canGenerate) {
      // wait for fresh questions (up to a budget); a slow generation still finishes and lands in the pool for next time
      const job = topUp(db, session, round, slot, missing, seenCategories);
      const made = await withTimeout(job, GEN_BUDGET_MS[slot.kind] ?? 45_000);
      if (made?.length) {
        slot.docs.push(...made);
        ranked = rankUnits(slot, seen);
      }
    }
    const picked = pick(slot, ranked);
    // running low for this candidate: write the next attempt's questions in the background while they work
    const byUnit = slot.kind === 'reading' || slot.kind === 'listening';
    const pickedUnseen = picked.filter((q) => !seen.has(String(q._id)));
    const left = ranked.unseenCount - (byUnit ? new Set(pickedUnseen.map((q) => unitKey(q, slot.kind))).size : pickedUnseen.length);
    if (canGenerate && left < slot.count && queued < 4) {
      serial(() => topUp(db, session, round, { ...slot, docs: [...slot.docs] }, slot.count - Math.max(0, left), seenCategories)).catch(() => {});
    }
    return picked;
  }));
  return chosen.flat();
}

/**
 * The questions of this session's section, chosen once per attempt and then fixed (a reload shows the same set).
 * Returns full questionBank docs in display order.
 */
export async function sessionQuestions(db, session, round) {
  if (Array.isArray(session.questionIds) && session.questionRound === round) {
    const docs = await db.collection('questionBank').find({ _id: { $in: session.questionIds } }).toArray();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    return session.questionIds.map((id) => byId.get(String(id))).filter(Boolean);
  }
  const key = `${session._id}:${round}`;
  if (!inflight.has(key)) {
    inflight.set(key, (async () => {
      const chosen = await buildSet(db, session, round);
      const ids = chosen.map((q) => q._id);
      // first writer wins, so two parallel requests can never give one attempt two different sets
      const res = await db.collection('examSessions').findOneAndUpdate(
        { _id: session._id, $or: [{ questionIds: { $exists: false } }, { questionRound: { $ne: round } }] },
        { $set: { questionIds: ids, questionRound: round } },
        { returnDocument: 'after' },
      );
      const doc = res?.value ?? res;
      if (doc && doc._id) return chosen;
      const fresh = await db.collection('examSessions').findOne({ _id: session._id });
      return sessionQuestions(db, fresh, round);
    })().finally(() => setTimeout(() => inflight.delete(key), 5000)));
  }
  return inflight.get(key);
}

/** Ids that make up this session's section (for scoring and reports); null when the session predates per-session sets. */
export function sessionQuestionIds(session, round) {
  if (Array.isArray(session.questionIds) && (!round || session.questionRound === round)) return session.questionIds;
  return null;
}
