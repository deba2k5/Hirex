// Coding round: judging state, errors from the runner, and the final score from server-judged results.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CodeWorkspace from '@/components/exam/CodeWorkspace';
import type { QuestionBankRow } from '@/lib/examRounds';
import { mockApi } from './api';

const question = (id: string): QuestionBankRow => ({
  id, round: 'coding1', qtype: 'coding', category: 'DSA', prompt: `Problem ${id}`, options: null, correctAnswer: null, points: 10,
  description: 'Read n, print 2n.', inputFormat: 'n', outputFormat: '2n', constraints: [], examples: [{ input: '2', output: '4' }],
  starterCode: { Python: 'print(int(input())*2)' },
} as unknown as QuestionBankRow);

const judged = (passed: number, total: number) => ({
  passed, total, fraction: passed / total,
  results: Array.from({ length: total }, (_, i) => ({ name: `Case ${i + 1}`, hidden: i > 0, passed: i < passed, status: i < passed ? 'Passed' : 'Wrong answer', timeMs: 5 })),
});

describe('coding workspace', () => {
  it('submits a solution to the server judge and shows the result', async () => {
    const api = mockApi({ 'POST /api/code/judge': () => judged(2, 3) });
    render(<CodeWorkspace sessionId="s1" title="Coding 1" durationMin={30} questions={[question('q1')]} onSubmit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /submit solution/i }));
    expect(await screen.findByText(/2\/3 passed · 1 failed/)).toBeInTheDocument();
    expect(screen.getByText(/submitted · 2\/3 tests/i)).toBeInTheDocument();
    expect(api.called('POST', '/api/code/judge')[0].body).toMatchObject({ sessionId: 's1', questionId: 'q1', samplesOnly: false });
  });

  it('shows the server\'s reason when judging is refused', async () => {
    mockApi({ 'POST /api/code/judge': () => [409, { error: 'session_closed', detail: 'Code can only be judged while the assessment is in progress.' }] });
    render(<CodeWorkspace sessionId="s1" title="Coding 1" durationMin={30} questions={[question('q1')]} onSubmit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /run samples/i }));
    expect(await screen.findByText('Code can only be judged while the assessment is in progress.')).toBeInTheDocument();
  });

  it('finishing the round scores every question from judged results', async () => {
    mockApi({ 'POST /api/code/judge': (body) => ((body as { questionId: string }).questionId === 'q1' ? judged(1, 1) : judged(0, 2)) });
    const onSubmit = vi.fn();
    render(<CodeWorkspace sessionId="s1" title="Coding 1" durationMin={30} questions={[question('q1'), question('q2')]} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole('button', { name: /finish|submit round|end/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ score: 10, pct: 50, questionScores: { q1: 10, q2: 0 } });
  });
});
