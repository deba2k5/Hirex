// Recruiter: the scheduled-exam list, an exam's results and reports, and editing who an exam is assigned to.
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExamScheduler from '@/components/admin/ExamScheduler';
import type { ExamDetail, ScheduledExam } from '@/lib/scheduledExams';
import { mockApi } from './api';

const HOUR = 3_600_000;
const candidates = [
  { id: 'c1', name: 'Asha Rao', email: 'asha@college.test', department: 'CSE', enrollmentNo: 'E1' },
  { id: 'c2', name: 'Ravi Kumar', email: 'ravi@college.test', department: 'ECE', enrollmentNo: 'E2' },
];
const exam: ScheduledExam = {
  id: 'x1', title: 'Placement drive', examType: 'general', examTypeLabel: 'General', status: 'published', phase: 'upcoming',
  startAt: new Date(Date.now() + 24 * HOUR).toISOString(), endAt: new Date(Date.now() + 25 * HOUR).toISOString(), durationMin: 60, timezone: 'UTC',
  notes: '', shuffle: false, lateEntryMin: 0, questionCount: 1, totalPoints: 2, audience: { mode: 'all', userIds: [] },
  reminder: { enabled: true, minutesBefore: 30, recipients: 'assigned', userIds: [], extraEmails: [] }, announce: true, source: null,
  mail: { announcedAt: null, announceCount: 0, reminderQueuedAt: null, reminderCount: 0 }, createdAt: new Date().toISOString(), publishedAt: new Date().toISOString(),
  assigned: 2, started: 1, submitted: 1, averagePct: 80,
} as ScheduledExam;
const detail: ExamDetail = {
  exam, locked: false, mailStats: {}, mailLog: [], mailConfigured: true, serverNow: new Date().toISOString(),
  questions: [{ id: 'q1', type: 'mcq', prompt: '2+2?', options: ['3', '4'], answer: '4', answerSource: 'paper', points: 2, section: null, explanation: null }],
  roster: [
    { userId: 'c1', name: 'Asha Rao', email: 'asha@college.test', department: 'CSE', enrollmentNo: 'E1', sessionId: 's1', status: 'submitted', startedAt: null, endedAt: null, score: 2, maxScore: 2, pct: 100, violations: 0 },
    { userId: 'c2', name: 'Ravi Kumar', email: 'ravi@college.test', department: 'ECE', enrollmentNo: 'E2', sessionId: null, status: 'not_started', startedAt: null, endedAt: null, score: null, maxScore: 2, pct: null, violations: 0 },
  ],
} as unknown as ExamDetail;

const ReportView = ({ report }: { report: { examTitle: string } }) => <div>Report for {report.examTitle}</div>;

describe('recruiter scheduled exams', () => {
  it('opens an exam\'s results and a candidate\'s report', async () => {
    mockApi({
      'GET /api/admin/exams': () => ({ exams: [exam], candidateCount: 2, serverNow: new Date().toISOString() }),
      'GET /api/admin/exams/x1': () => detail,
      'GET /api/exam/sessions/s1/report': () => ({ report: { examTitle: 'Placement drive' } }),
    });
    const user = userEvent.setup();
    render(<ExamScheduler candidates={candidates} ReportView={ReportView} />);
    await user.click((await screen.findAllByText('Placement drive'))[0]);
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getAllByText("100%").length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /^report$/i }));
    expect(await screen.findByText('Report for Placement drive')).toBeInTheDocument();
  });

  it('changes the audience to selected candidates and saves it', async () => {
    const api = mockApi({
      'GET /api/admin/exams': () => ({ exams: [exam], candidateCount: 2, serverNow: new Date().toISOString() }),
      'GET /api/admin/exams/x1': () => detail,
      'PUT /api/admin/exams/x1': (body) => ({ exam: { ...exam, audience: (body as { audience: ScheduledExam['audience'] }).audience } }),
    });
    const user = userEvent.setup();
    render(<ExamScheduler candidates={candidates} ReportView={ReportView} />);
    await user.click((await screen.findAllByText('Placement drive'))[0]);
    await user.click(await screen.findByRole('button', { name: /edit/i }));
    await user.click(await screen.findByRole("button", { name: /continue/i }));
    await user.click(await screen.findByRole("button", { name: /continue/i }));
    await user.click(await screen.findByRole('button', { name: 'Selected candidates' }));
    await user.click(await screen.findByRole('button', { name: /asha rao/i }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.called('PUT', '/api/admin/exams/x1')).toHaveLength(1));
    expect(api.called('PUT', '/api/admin/exams/x1')[0].body).toMatchObject({ audience: { mode: 'selected', userIds: ['c1'] } });
  });

  it('refuses to save a selected audience with nobody in it', async () => {
    const api = mockApi({
      'GET /api/admin/exams': () => ({ exams: [exam], candidateCount: 2, serverNow: new Date().toISOString() }),
      'GET /api/admin/exams/x1': () => detail,
    });
    const user = userEvent.setup();
    render(<ExamScheduler candidates={candidates} ReportView={ReportView} />);
    await user.click((await screen.findAllByText('Placement drive'))[0]);
    await user.click(await screen.findByRole('button', { name: /edit/i }));
    await user.click(await screen.findByRole("button", { name: /continue/i }));
    await user.click(await screen.findByRole("button", { name: /continue/i }));
    await user.click(await screen.findByRole('button', { name: 'Selected candidates' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/choose at least one candidate/i)).toBeInTheDocument();
    expect(api.called('PUT', '/api/admin/exams/x1')).toHaveLength(0);
  });
});
