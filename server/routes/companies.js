import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { fixEscapes } from '../lib/runner.js';
import { testKey } from '../lib/codeKey.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { promptText } from '../lib/prompts.js';

const router = express.Router();

router.get('/companies', asyncHandler(async (_req, res) => {
  const db = await getDb();
  const companies = await db.collection('companies').find({ isActive: true }).sort({ name: 1 }).toArray();
  res.json({
    companies: companies.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      passThresholdPct: c.passThresholdPct,
      technicalDurationMin: c.technicalDurationMin,
      englishDurationMin: c.englishDurationMin ?? 45,
      aptitudeDurationMin: c.aptitudeDurationMin ?? 45,
      aiTechnicalDurationMin: c.aiTechnicalDurationMin ?? 60,
      coding1DurationMin: c.coding1DurationMin ?? 75,
      coding2DurationMin: c.coding2DurationMin ?? 60,
      technicalInterviewDurationMin: c.technicalInterviewDurationMin ?? 30,
      personalDurationMin: c.personalDurationMin,
      hrDurationMin: c.hrDurationMin,
    })),
  });
}));

router.get('/companies/:id', asyncHandler(async (req, res) => {
  let companyObjectId;
  try {
    companyObjectId = new ObjectId(req.params.id);
  } catch {
    return res.status(400).json({ error: 'invalid_input' });
  }
  const db = await getDb();
  const c = await db.collection('companies').findOne({ _id: companyObjectId });
  if (!c) return res.status(404).json({ error: 'not_found' });
  res.json({
    company: {
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      passThresholdPct: c.passThresholdPct,
      technicalDurationMin: c.technicalDurationMin,
      englishDurationMin: c.englishDurationMin ?? 45,
      aptitudeDurationMin: c.aptitudeDurationMin ?? 45,
      aiTechnicalDurationMin: c.aiTechnicalDurationMin ?? 60,
      coding1DurationMin: c.coding1DurationMin ?? 75,
      coding2DurationMin: c.coding2DurationMin ?? 60,
      technicalInterviewDurationMin: c.technicalInterviewDurationMin ?? 30,
      personalDurationMin: c.personalDurationMin,
      hrDurationMin: c.hrDurationMin,
    },
  });
}));

router.get('/question-bank', asyncHandler(async (req, res) => {
  const { companyId, round } = req.query;
  if (!companyId || !round) return res.status(400).json({ error: 'invalid_input', detail: 'companyId and round are required' });

  let companyObjectId;
  try {
    companyObjectId = new ObjectId(String(companyId));
  } catch {
    return res.status(400).json({ error: 'invalid_input', detail: 'companyId is not a valid id' });
  }

  const db = await getDb();
  const questions = await db.collection('questionBank').find({ companyId: companyObjectId, round, sessionId: { $exists: false } }).toArray();
  // real public / hidden test counts for coding problems (from the generated, validated tests)
  const counts = new Map();
  for (const q of questions.filter((x) => x.qtype === 'coding')) {
    const cached = await db.collection('codeTests').findOne({ key: testKey(q) });
    if (cached?.tests?.length) {
      const pubGen = cached.tests.filter((t) => t.public).length;
      counts.set(String(q._id), { visible: (q.examples?.length ?? 0) + pubGen, hidden: cached.tests.length - pubGen });
    }
  }
  res.json({
    questions: questions.map((q) => ({
      id: q._id.toString(),
      round: q.round,
      qtype: q.qtype,
      category: q.category ?? null,
      subtopic: q.subtopic ?? q.qtype ?? null,
      prompt: promptText(q.prompt),
      options: q.options ?? null,
      // answer keys never leave the server; scoring happens in routes/exam.js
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
    })),
  });
}));

export default router;
