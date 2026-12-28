// Regression for issue #7: when the interview timer runs out, the score must come from the latest answers,
// not from the empty answers captured when the timer started.
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LiveInterview from '@/components/LiveInterview';

const runClock = async (ms: number) => {
  for (let left = ms; left > 0; left -= 30_000) {
    await act(async () => { vi.advanceTimersByTime(Math.min(30_000, left)); });
  }
};

describe('live interview timeout', () => {
  it('scores the answers typed before time ran out, and completes once', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const onComplete = vi.fn();
    render(<LiveInterview onComplete={onComplete} onBack={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /start interview/i }));

    const editor = document.querySelector('textarea');
    expect(editor).not.toBeNull();
    fireEvent.change(editor!, { target: { value: 'def solution(nums):\n    seen = {}\n    for i, n in enumerate(nums):\n        if n in seen: return [seen[n], i]\n        seen[n] = i\n' } });

    await runClock(45 * 60_000 + 1_000); // the 45-minute timer runs out
    await runClock(4_000); // results screen, then onComplete after 3 s
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0]).toBeGreaterThan(0);

    await runClock(10_000);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('scores zero when nothing was answered', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const onComplete = vi.fn();
    render(<LiveInterview onComplete={onComplete} onBack={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /start interview/i }));
    await runClock(45 * 60_000 + 5_000);
    expect(onComplete).toHaveBeenCalledWith(0);
  });
});
