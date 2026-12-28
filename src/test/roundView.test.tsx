// Exam answering flow shared by practice sections and scheduled exams: resume, autosave, timer expiry and submit.
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import RoundView from '@/components/exam/RoundView';
import type { QuestionBankRow } from '@/lib/examRounds';

const q = (id: string, extra: Partial<QuestionBankRow> = {}): QuestionBankRow => ({
  id, round: 'scheduled', qtype: 'behavioral', category: null, subtopic: 'Written answer', prompt: `Question ${id}`, options: null, correctAnswer: null, points: 5, ...extra,
});
const questions = [q('a'), q('b')];

describe('answering an exam', () => {
  it('resumes saved answers and autosaves a few seconds after typing', async () => {
    vi.useFakeTimers();
    const onAutosave = vi.fn().mockResolvedValue(undefined);
    render(<RoundView title="Final" durationMin={30} questions={questions} initialAnswers={{ a: 'saved before' }} onAutosave={onAutosave} onSubmit={() => {}} />);
    const box = screen.getByPlaceholderText('Type your answer here...');
    expect(box).toHaveValue('saved before');

    fireEvent.change(box, { target: { value: 'saved before, and more' } });
    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(onAutosave).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(onAutosave).toHaveBeenCalledWith({ a: 'saved before, and more' });
    expect(screen.getByText('All answers saved')).toBeInTheDocument();
  });

  it('warns when an autosave fails', async () => {
    vi.useFakeTimers();
    const onAutosave = vi.fn().mockRejectedValue(new Error('offline'));
    render(<RoundView title="Final" durationMin={30} questions={questions} onAutosave={onAutosave} onSubmit={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText('Type your answer here...'), { target: { value: 'x' } });
    await act(async () => { vi.advanceTimersByTime(3_000); });
    expect(screen.getByText(/not saved/i)).toBeInTheDocument();
  });

  it('submits on its own at the bell, with the latest answers, exactly once', async () => {
    vi.useFakeTimers();
    const onSubmit = vi.fn();
    render(<RoundView title="Final" durationMin={1} questions={questions} onSubmit={onSubmit} />);
    // the clock is a chain of 1-second timeouts, so it advances one act() at a time
    const tick = async (seconds: number) => { for (let i = 0; i < seconds; i++) await act(async () => { vi.advanceTimersByTime(1_000); }); };
    await tick(55);
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText('Type your answer here...'), { target: { value: 'typed just before the bell' } });
    await tick(20);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].answers).toEqual({ a: 'typed just before the bell' });
  });

  it('asks before submitting with unanswered questions in exam mode, and respects "cancel"', async () => {
    const onSubmit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<RoundView title="Final" durationMin={30} questions={questions} onSubmit={onSubmit} examMode />);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit exam' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/2 questions are unanswered/));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Submit exam' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('scores multiple choice from the chosen option', async () => {
    const onSubmit = vi.fn();
    render(<RoundView title="Aptitude" durationMin={30} questions={[q('m', { qtype: 'mcq', options: ['3', '4'], correctAnswer: '4', points: 2 })]} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByLabelText('4'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit Round' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ answers: { m: '4' } }));
  });
});
