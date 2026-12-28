// Grading for the pre-test system check.
export type CheckState = 'idle' | 'running' | 'pass' | 'warn' | 'fail';

// what the proctored exam needs: a steady connection for snapshots and recordings, not a fast one
export const LIMITS = { latencyWarnMs: 400, latencyFailMs: 1200, downWarnMbps: 2, downFailMbps: 0.5, upWarnMbps: 1, upFailMbps: 0.3 };
export const MIC_THRESHOLD = 0.06;

/** Grades a measured value: at or above `warn` passes, at or above `fail` warns, below fails (reversed for latency). */
export function grade(value: number, warn: number, fail: number, lowerIsBetter = false): CheckState {
  if (lowerIsBetter) return value <= warn ? 'pass' : value <= fail ? 'warn' : 'fail';
  return value >= warn ? 'pass' : value >= fail ? 'warn' : 'fail';
}

export const worst = (...s: CheckState[]): CheckState => (s.includes('fail') ? 'fail' : s.includes('warn') ? 'warn' : 'pass');
