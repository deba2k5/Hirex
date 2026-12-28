// Company placement drives: a company and role, who may apply (department, batch, minimum CGPA), and stages, each a
// scheduled exam or a practice section with a cutoff. Every eligible student is placed automatically:
// shortlisted when they clear every stage, not shortlisted when they miss a cutoff, pending while a stage is
// still to be taken. A recruiter can include or exclude a student by hand, with a reason; publishing freezes
// the shortlist as it stands.
import { ObjectId } from 'mongodb';
import { SECTIONS } from './placement.js';

export const MAX_STAGES = 6;
const oid = (v) => (ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);
const list = (v, max) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(','))
  .map((x) => text(x, max)).filter(Boolean))].slice(0, 50);

/** Validates a drive from the request body. Returns { value } or { error }. */
export function readDrive(b = {}) {
  const company = text(b.company, 120);
  if (company.length < 2) return { error: 'Name the company (2 to 120 characters).' };
  const role = text(b.role, 120);
  if (role.length < 2) return { error: 'Name the role (2 to 120 characters).' };
  let minCgpa = null;
  if (b.eligibility?.minCgpa !== undefined && b.eligibility?.minCgpa !== null && b.eligibility?.minCgpa !== '') {
    minCgpa = Number(b.eligibility.minCgpa);
    if (!Number.isFinite(minCgpa) || minCgpa < 0 || minCgpa > 10) return { error: 'Minimum CGPA must be between 0 and 10.' };
    minCgpa = Math.round(minCgpa * 100) / 100;
  }
  const stagesIn = Array.isArray(b.stages) ? b.stages : [];
  if (!stagesIn.length) return { error: 'Add at least one stage: a scheduled exam or a practice section, with its cutoff.' };
  if (stagesIn.length > MAX_STAGES) return { error: `A drive has at most ${MAX_STAGES} stages.` };
  const stages = [];
  for (const [i, s] of stagesIn.entries()) {
    const cutoff = Number(s?.cutoff);
    if (!Number.isFinite(cutoff) || cutoff < 0 || cutoff > 100) return { error: `Stage ${i + 1}: the cutoff must be a percentage from 0 to 100.` };
    if (s?.kind === 'exam') {
      const examId = oid(s.examId);
      if (!examId) return { error: `Stage ${i + 1}: choose a scheduled exam.` };
      stages.push({ kind: 'exam', examId, cutoff });
    } else if (s?.kind === 'section') {
      if (!SECTIONS[s.section]) return { error: `Stage ${i + 1}: choose a practice section.` };
      stages.push({ kind: 'section', section: s.section, cutoff });
    } else return { error: `Stage ${i + 1}: choose a scheduled exam or a practice section.` };
  }
  const deadline = b.deadline ? new Date(b.deadline) : null;
  if (deadline && Number.isNaN(deadline.getTime())) return { error: 'Pick a valid closing date.' };
  return {
    value: {
      company,
      role,
      ctc: text(b.ctc, 60),
      location: text(b.location, 120),
      notes: text(b.notes, 1000),
      deadline,
      eligibility: { branches: list(b.eligibility?.branches, 80), batches: list(b.eligibility?.batches, 20), minCgpa },
      stages,
    },
  };
}

/** Is this student allowed to apply? Returns null when they are, else the reason. */
export function ineligibility(student, e = {}) {
  if (e.branches?.length && !e.branches.includes(student.branch)) return 'department';
  if (e.batches?.length && !e.batches.includes(student.batch)) return 'batch';
  if (typeof e.minCgpa === 'number' && !(typeof student.cgpa === 'number' && student.cgpa >= e.minCgpa)) return 'cgpa';
  return null;
}

/**
 * Places every eligible student. `examScores` maps `${examId}:${userId}` to the best finished percentage.
 * Returns rows { ...student, stages: [{ pct, result }], auto, decision, status }.
 */
export function evaluateDrive(drive, students, examScores) {
  const decisions = new Map((drive.decisions ?? []).map((d) => [d.email, d]));
  const rows = [];
  for (const s of students) {
    if (ineligibility(s, drive.eligibility)) continue;
    const stages = drive.stages.map((st) => {
      const pct = !s.id ? null
        : st.kind === 'exam' ? examScores.get(`${st.examId}:${s.id}`) ?? null
          : s.sections[st.section] ?? null;
      return { pct, result: pct === null ? 'pending' : pct >= st.cutoff ? 'pass' : 'fail' };
    });
    const auto = !s.joined ? 'not_joined'
      : stages.some((x) => x.result === 'fail') ? 'not_shortlisted'
        : stages.every((x) => x.result === 'pass') ? 'shortlisted' : 'pending';
    const d = decisions.get(s.email) ?? null;
    const status = d?.decision === 'include' ? 'shortlisted' : d?.decision === 'exclude' ? 'not_shortlisted' : auto;
    const scored = stages.map((x) => x.pct).filter((x) => typeof x === 'number');
    rows.push({
      ...s,
      stages,
      auto,
      decision: d ? { decision: d.decision, note: d.note, at: d.at } : null,
      status,
      driveScore: scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : null,
    });
  }
  const rank = { shortlisted: 0, pending: 1, not_shortlisted: 2, not_joined: 3 };
  rows.sort((a, b) => rank[a.status] - rank[b.status] || (b.driveScore ?? -1) - (a.driveScore ?? -1) || a.name.localeCompare(b.name));
  const counts = { eligible: rows.length, shortlisted: 0, pending: 0, not_shortlisted: 0, not_joined: 0 };
  for (const r of rows) counts[r.status] += 1;
  return { rows, counts };
}
