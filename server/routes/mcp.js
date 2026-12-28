// Hirex MCP server (Model Context Protocol, Streamable HTTP, JSON responses). See docs/INTEGRATIONS.md.
//   POST /api/mcp   JSON-RPC 2.0: initialize, ping, tools/list, tools/call
// Authenticated with an organization API key or a recruiter's own session. The organization comes from those
// credentials only: no tool takes an organization argument. Read tools return what the recruiter already sees
// in the portal, never answers, answer keys or hidden tests. Draft tools save unpublished drafts only, and only
// after a preview and an explicit confirmation.
import express from 'express';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { hasScope, integrationAuth } from '../lib/apiKeys.js';
import { examCandidates, examProgress, findExam, listExams } from '../lib/integrationData.js';
import { normalizeQuestion, parsePaper } from '../lib/paperParser.js';
import { recordAudit } from '../lib/audit.js';
import { checkDraft, createDraftExam } from './scheduledExams.js';

export const mcp = express.Router();
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const CONFIRM_TTL_MS = 10 * 60_000;
const hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

const TOOLS = [
  {
    name: 'list_scheduled_exams', scope: 'exams:read',
    description: 'List scheduled exams visible to you, newest first, with schedule and counts of assigned, started and submitted candidates.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        status: { type: 'string', enum: ['draft', 'published', 'cancelled'] },
        from: { type: 'string', description: 'ISO date: exams starting on or after' },
        to: { type: 'string', description: 'ISO date: exams starting on or before' },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: 'get_exam_progress', scope: 'exams:read',
    description: 'Progress of one exam: assigned, not started, in progress and submitted counts, and average, lowest and highest score.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['examId'], properties: { examId: { type: 'string' } } },
  },
  {
    name: 'list_exam_candidates', scope: 'results:read',
    description: 'The roster of one exam: each candidate\'s attempt status, score and number of integrity flags. No answers or answer keys.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['examId'],
      properties: {
        examId: { type: 'string' },
        status: { type: 'string', description: 'Comma-separated: not_started, face_gate_pending, pending_manual_review, in_progress, abandoned, submitted, auto_submitted' },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
        offset: { type: 'integer', minimum: 0 },
      },
    },
  },
  {
    name: 'preview_exam_draft', scope: 'drafts:write',
    description: 'Prepare an unpublished exam draft from question text, or from the questions of an existing exam, and show what would be saved. '
      + 'Nothing is saved: ask the recruiter to confirm, then call save_exam_draft with the confirmationToken.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['title'],
      properties: {
        title: { type: 'string', minLength: 3, maxLength: 140 },
        questionsText: { type: 'string', description: 'The question paper as plain text' },
        fromExamId: { type: 'string', description: 'Copy the questions of this existing exam instead' },
        startAt: { type: 'string', description: 'ISO date-time; defaults to 7 days from now' },
        durationMin: { type: 'integer', minimum: 5, maximum: 600 },
        timezone: { type: 'string' },
      },
    },
  },
  {
    name: 'save_exam_draft', scope: 'drafts:write',
    description: 'Save a previewed draft as an UNPUBLISHED exam after the recruiter explicitly confirmed it. It is never published and nobody is emailed. '
      + 'Returns the draft id to continue editing in Hirex.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['confirmationToken', 'confirm'],
      properties: { confirmationToken: { type: 'string' }, confirm: { type: 'boolean', const: true, description: 'Must be true, and only after the recruiter said yes' } },
    },
  },
];

class ToolError extends Error {}
const DAY = 86_400_000;

async function questionsFrom(db, req, args) {
  if (args.fromExamId) {
    const exam = await findExam(db, req, args.fromExamId);
    if (!exam) throw new ToolError('That exam was not found.');
    const rows = await db.collection('questionBank').find({ paperId: exam._id }).sort({ order: 1 }).toArray();
    return {
      source: { fileName: `copy of ${exam.title}`.slice(0, 160), chars: null, engine: 'copy' },
      questions: rows.map((q, i) => normalizeQuestion({ type: q.answerType ?? (q.qtype === 'mcq' ? 'mcq' : 'descriptive'), prompt: q.prompt, options: q.options ?? [], answer: q.correctAnswer ?? '', points: q.points, section: q.category, explanation: q.explanation }, i)).filter(Boolean),
    };
  }
  const text = String(args.questionsText ?? '');
  if (text.replace(/\s+/g, '').length < 20) throw new ToolError('Give the questions as text (questionsText), or an exam to copy them from (fromExamId).');
  const parsed = await parsePaper(text.slice(0, 200_000));
  return { source: { fileName: 'MCP draft', chars: text.length, engine: parsed.engine }, questions: parsed.questions, durationMin: parsed.durationMin };
}

async function previewDraft(db, req, args) {
  const { questions, source, durationMin } = await questionsFrom(db, req, args);
  const { value, error, problems } = checkDraft({
    title: args.title, examType: 'general', startAt: args.startAt ?? new Date(Date.now() + 7 * DAY).toISOString(),
    durationMin: args.durationMin ?? durationMin ?? 60, timezone: args.timezone ?? 'UTC', questions,
  });
  if (error) throw new ToolError(error);
  const token = crypto.randomBytes(24).toString('base64url');
  await db.collection('mcpPendingDrafts').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {});
  await db.collection('mcpPendingDrafts').insertOne({
    _id: hash(token), orgId: req.orgId ? new ObjectId(req.orgId) : null, actorId: req.integration.actorId, keyId: req.integration.keyId ?? null,
    draft: value, source, createdAt: new Date(), expiresAt: new Date(Date.now() + CONFIRM_TTL_MS), usedAt: null,
  });
  return {
    confirmationToken: token,
    expiresAt: new Date(Date.now() + CONFIRM_TTL_MS),
    nextStep: 'Show this preview to the recruiter. Only if they confirm, call save_exam_draft with this confirmationToken and confirm: true.',
    preview: {
      title: value.title, startAt: value.startAt, durationMin: value.durationMin, timezone: value.timezone, questionCount: value.questions.length,
      totalPoints: Math.round(value.questions.reduce((s, q) => s + q.points, 0) * 10) / 10,
      questions: value.questions.map((q, i) => ({ n: i + 1, type: q.type, prompt: q.prompt.slice(0, 300), options: q.type === 'mcq' ? q.options : undefined, points: q.points, hasAnswerKey: Boolean(q.answer) })),
    },
    warnings: problems,
  };
}

async function saveDraft(db, req, args) {
  if (args.confirm !== true) throw new ToolError('Ask the recruiter to confirm the preview first, then pass confirm: true.');
  const now = new Date();
  const r = await db.collection('mcpPendingDrafts').findOneAndUpdate(
    { _id: hash(args.confirmationToken ?? ''), usedAt: null, expiresAt: { $gt: now }, orgId: req.orgId ? new ObjectId(req.orgId) : null, actorId: req.integration.actorId },
    { $set: { usedAt: now } },
  );
  const pending = r?.value !== undefined ? r.value : r;
  if (!pending?._id) throw new ToolError('That confirmation token is unknown, already used or expired. Preview the draft again.');
  const exam = await createDraftExam(db, { orgId: req.orgId, createdBy: req.integration.actorId, value: { ...pending.draft, startAt: new Date(pending.draft.startAt) }, source: pending.source });
  await recordAudit(db, req, { action: 'exam.create', orgId: exam.orgId, target: { type: 'exam', id: exam._id, label: exam.title }, after: { status: 'draft', questionCount: exam.questionCount }, note: `Draft saved through MCP (${req.integration.kind === 'key' ? 'API key' : 'recruiter session'})` });
  return { draftId: String(exam._id), status: 'draft', title: exam.title, questionCount: exam.questionCount, nextStep: 'Open Scheduled exams in Hirex to review, edit and publish it.' };
}

async function callTool(db, req, name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { rpcError: { code: -32602, message: `Unknown tool: ${name}` } };
  if (!hasScope(req, tool.scope)) return { result: errorResult(`This key does not have the "${tool.scope}" permission.`) };
  if ('orgId' in args || 'organizationId' in args) return { result: errorResult('The organization comes from your credentials; do not pass one.') };
  try {
    let data;
    if (name === 'list_scheduled_exams') data = await listExams(db, req, args);
    else if (name === 'get_exam_progress') data = await examProgress(db, req, args.examId);
    else if (name === 'list_exam_candidates') data = await examCandidates(db, req, args.examId, args);
    else if (name === 'preview_exam_draft') data = await previewDraft(db, req, args);
    else data = await saveDraft(db, req, args);
    if (data == null) return { result: errorResult('Not found. The exam may not exist or may belong to another institution.') };
    return { result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false } };
  } catch (err) {
    if (err instanceof ToolError) return { result: errorResult(err.message) };
    throw err;
  }
}
const errorResult = (message) => ({ content: [{ type: 'text', text: message }], isError: true });

mcp.get('/', (_req, res) => res.set('Allow', 'POST').status(405).json({ error: 'method_not_allowed', detail: 'This MCP server answers POSTed JSON-RPC requests.' }));

mcp.post('/', integrationAuth(getDb), asyncHandler(async (req, res) => {
  const msg = req.body;
  const reply = (body) => res.json({ jsonrpc: '2.0', id: msg?.id ?? null, ...body });
  if (Array.isArray(msg)) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch requests are not supported.' } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } });
  // notifications (no id) are acknowledged without a body
  if (msg.id === undefined || msg.id === null) return res.status(202).end();

  const db = await getDb();
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return reply({
        result: {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'hirex', title: 'Hirex recruiter tools', version: '1.0.0' },
          instructions: 'Read-only tools answer questions about your institution\'s scheduled exams and candidates. '
            + 'Draft tools never publish: always show preview_exam_draft\'s preview and get the recruiter\'s explicit yes before save_exam_draft.',
        },
      });
    }
    case 'ping':
      return reply({ result: {} });
    case 'tools/list':
      return reply({ result: { tools: TOOLS.filter((t) => hasScope(req, t.scope)).map(({ scope, ...t }) => t) } });
    case 'tools/call': {
      const out = await callTool(db, req, msg.params?.name, msg.params?.arguments ?? {});
      return out.rpcError ? reply({ error: out.rpcError }) : reply({ result: out.result });
    }
    default:
      return reply({ error: { code: -32601, message: `Method not found: ${msg.method}` } });
  }
}));
