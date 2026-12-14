import express from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { questionDtos } from '../lib/questionDto.js';
import { cached } from '../lib/cache.js';
import { asyncHandler } from '../lib/asyncHandler.js';

const router = express.Router();

router.get('/companies', asyncHandler(async (_req, res) => {
  const db = await getDb();
  const companies = await cached('company', 'active', 60_000, () => db.collection('companies').find({ isActive: true }).sort({ name: 1 }).toArray());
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

const PUBLIC_ROUNDS = new Set(['english', 'aptitude', 'ai_technical', 'coding1', 'coding2', 'technical_interview', 'technical', 'personal', 'hr']);

router.get('/question-bank', asyncHandler(async (req, res) => {
  const { companyId, round } = req.query;
  if (!companyId || !round) return res.status(400).json({ error: 'invalid_input', detail: 'companyId and round are required' });

  let companyObjectId;
  try {
    companyObjectId = new ObjectId(String(companyId));
  } catch {
    return res.status(400).json({ error: 'invalid_input', detail: 'companyId is not a valid id' });
  }

  // only the public practice rounds: never scheduled-exam papers, and never a query operator smuggled in as `round`
  if (!PUBLIC_ROUNDS.has(String(round))) return res.status(400).json({ error: 'invalid_input', detail: 'unknown round' });

  const db = await getDb();
  const questions = await db.collection('questionBank').find({ companyId: companyObjectId, round: String(round), sessionId: { $exists: false }, paperId: { $exists: false } }).toArray();
  res.json({ questions: await questionDtos(db, questions) });
}));

export default router;
