// Shared rules for what a candidate may still do with an exam session.
// Allowlists, not blocklists: a status added later stays locked until it is named here.
import { sessionQuestionIds } from './questionSet.js';

export const DONE_STATUSES = ['submitted', 'auto_submitted'];
// A scheduled exam left mid-way is 'abandoned' until the candidate rejoins (back to in_progress); closed meanwhile.
export const TERMINAL_STATUSES = [...DONE_STATUSES, 'abandoned'];
// Answers that arrive just after a scheduled exam's bell (the final autosave in flight) still count.
export const DEADLINE_GRACE_MS = 90_000;
const CODING_ROUNDS = ['coding1', 'coding2'];

const isScheduled = (session) => session?.section === 'scheduled';

/** Whether the candidate can still be working in this session right now. */
export function sessionOpen(session, now = Date.now()) {
  if (!session || TERMINAL_STATUSES.includes(session.status)) return false;
  if (isScheduled(session)) {
    if (session.finalizing) return false;
    if (session.deadlineAt && now > new Date(session.deadlineAt).getTime() + DEADLINE_GRACE_MS) return false;
    return true;
  }
  return session.status === 'in_progress';
}

/** Whether a question belongs to this session's own paper. */
export function questionInSession(session, question) {
  if (!session || !question) return false;
  const ids = sessionQuestionIds(session);
  if (ids) return ids.some((id) => String(id) === String(question._id));
  // Sessions from before per-session question sets: the company's shared coding pool, never another session's.
  return (
    !question.sessionId &&
    CODING_ROUNDS.includes(question.round) &&
    String(question.companyId) === String(session.companyId)
  );
}

/** The live interview may start or take answers only while its session is in progress. */
export const interviewOpen = (session) => session?.status === 'in_progress';
