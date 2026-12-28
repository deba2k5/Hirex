// Approved accommodations for one candidate in one scheduled exam: extra time, break time, assistive technology.
// They change only that candidate's attempt; an exam without accommodations behaves exactly as before.
import { ObjectId } from 'mongodb';
import { examEnd } from './scheduler.js';

const MIN = 60_000;
export const MAX_EXTRA_MINUTES = 600;
export const MAX_BREAK_MINUTES = 180;
/** Proctoring events that assistive technology (screen readers, magnifiers, dictation apps) causes on its own. */
export const ASSISTIVE_EXEMPT_TYPES = ['TAB_HIDDEN', 'LOOKING_AWAY'];

/** Validates recruiter input. Returns { value } or { error }. */
export function readAccommodation(body) {
  const b = body ?? {};
  const extraMinutes = Math.round(Number(b.extraMinutes ?? 0));
  const breakMinutes = Math.round(Number(b.breakMinutes ?? 0));
  if (!Number.isFinite(extraMinutes) || extraMinutes < 0 || extraMinutes > MAX_EXTRA_MINUTES) return { error: `Extra time must be 0 to ${MAX_EXTRA_MINUTES} minutes.` };
  if (!Number.isFinite(breakMinutes) || breakMinutes < 0 || breakMinutes > MAX_BREAK_MINUTES) return { error: `Break time must be 0 to ${MAX_BREAK_MINUTES} minutes.` };
  const assistiveTech = b.assistiveTech === true;
  const note = String(b.note ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
  if (!extraMinutes && !breakMinutes && !assistiveTech) return { error: 'Choose at least one accommodation, or remove it instead.' };
  return { value: { extraMinutes, breakMinutes, assistiveTech, note } };
}

/** Minutes added to this candidate's end time. */
export const addedMinutes = (a) => (a ? (a.extraMinutes ?? 0) + (a.breakMinutes ?? 0) : 0);

/** This candidate's own end time for the exam. */
export const personalDeadline = (exam, a) => new Date(examEnd(exam).getTime() + addedMinutes(a) * MIN);

export async function findAccommodation(db, examId, userId) {
  return db.collection('accommodations').findOne({ examId: new ObjectId(String(examId)), userId: new ObjectId(String(userId)) });
}

/**
 * The latest end time of anyone's attempt. Answer keys stay hidden until then, so a candidate who finished on time
 * cannot pass the key to one still writing with extra time.
 */
export async function refreshKeyReveal(db, exam) {
  const rows = await db.collection('accommodations').find({ examId: exam._id }).project({ extraMinutes: 1, breakMinutes: 1 }).toArray();
  const most = rows.reduce((m, a) => Math.max(m, addedMinutes(a)), 0);
  const keyRevealAt = new Date(examEnd(exam).getTime() + most * MIN);
  await db.collection('scheduledExams').updateOne({ _id: exam._id }, { $set: { keyRevealAt } });
  await db.collection('examSessions').updateMany({ scheduledExamId: exam._id }, { $set: { keyRevealAt } });
  return keyRevealAt;
}

export const accommodationDto = (a) => (a ? {
  userId: String(a.userId),
  extraMinutes: a.extraMinutes ?? 0,
  breakMinutes: a.breakMinutes ?? 0,
  assistiveTech: Boolean(a.assistiveTech),
  note: a.note ?? '',
  updatedAt: a.updatedAt ?? null,
} : null);
