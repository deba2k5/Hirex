import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScheduledExamsStrip from '@/components/exam/ScheduledExamsStrip';
import type { CandidateExam } from '@/lib/scheduledExams';
import { mockApi } from './api';

const MIN = 60_000;
const exam = (extra: Partial<CandidateExam>): CandidateExam => ({
  id: 'e1', title: 'Final round', examType: 'general', examTypeLabel: 'General', startAt: new Date(Date.now() - MIN).toISOString(),
  endAt: new Date(Date.now() + 59 * MIN).toISOString(), durationMin: 60, notes: '', questionCount: 10, totalPoints: 20, phase: 'live', joinBy: null, attempt: null, ...extra,
});

describe('scheduled exams on the candidate home', () => {
  it('starts a live exam and hands over the session', async () => {
    const api = mockApi({
      'GET /api/scheduled/mine': () => ({ serverNow: new Date().toISOString(), exams: [exam({})] }),
      'POST /api/scheduled/e1/start': () => [201, { sessionId: 's1', resumed: false }],
    });
    const onSessionReady = vi.fn();
    render(<ScheduledExamsStrip onSessionReady={onSessionReady} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /start exam/i }));
    await waitFor(() => expect(onSessionReady).toHaveBeenCalledWith('s1'));
    expect(api.called('POST', '/api/scheduled/e1/start')).toHaveLength(1);
  });

  it('offers to rejoin an attempt in progress', async () => {
    mockApi({
      'GET /api/scheduled/mine': () => ({ serverNow: new Date().toISOString(), exams: [exam({ attempt: { sessionId: 's1', status: 'in_progress', pct: null, score: null, maxScore: null, endedAt: null } })] }),
      'POST /api/scheduled/e1/start': () => ({ sessionId: 's1', resumed: true }),
    });
    const onSessionReady = vi.fn();
    render(<ScheduledExamsStrip onSessionReady={onSessionReady} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /rejoin exam/i }));
    await waitFor(() => expect(onSessionReady).toHaveBeenCalledWith('s1'));
  });

  it('keeps an upcoming exam locked, and shows why a start was refused', async () => {
    mockApi({
      'GET /api/scheduled/mine': () => ({
        serverNow: new Date().toISOString(),
        exams: [exam({ id: 'later', title: 'Later exam', startAt: new Date(Date.now() + 60 * MIN).toISOString(), endAt: new Date(Date.now() + 120 * MIN).toISOString(), phase: 'upcoming' }), exam({})],
      }),
      'POST /api/scheduled/e1/start': () => [409, { error: 'entry_closed', detail: 'Entry closed 10 minutes after the start.' }],
    });
    render(<ScheduledExamsStrip onSessionReady={() => {}} />);
    expect(await screen.findByRole('button', { name: /opens at/i })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole('button', { name: /start exam/i }));
    expect(await screen.findByText('Entry closed 10 minutes after the start.')).toBeInTheDocument();
  });

  it('shows the score of a submitted exam and opens its report', async () => {
    mockApi({ 'GET /api/scheduled/mine': () => ({ serverNow: new Date().toISOString(), exams: [exam({ attempt: { sessionId: 's9', status: 'submitted', pct: 85, score: 17, maxScore: 20, endedAt: new Date().toISOString() } })] }) });
    const onOpenReport = vi.fn();
    render(<ScheduledExamsStrip onSessionReady={() => {}} onOpenReport={onOpenReport} />);
    expect(await screen.findByText('85%')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /report/i }));
    expect(onOpenReport).toHaveBeenCalledWith('s9');
  });
});
