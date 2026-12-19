// Display helpers for test runs and results.
import { formatDuration } from './format.js';

export const RESULT_STATUS_OPTIONS = [
  { value: 'PASSED', label: 'Passed' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'BLOCKED', label: 'Blocked' },
  { value: 'SKIPPED', label: 'Skipped' },
];

/** Duration of a run from its timestamps ("1m 05s"); running runs count up to now. */
export function formatRunDuration(run) {
  const start = new Date(run.startedAt).getTime();
  const end = run.completedAt ? new Date(run.completedAt).getTime() : Date.now();
  return formatDuration(Math.max(0, Math.round((end - start) / 1000)));
}

/** 1234 -> "1.2 s", 80 -> "80 ms". */
export function formatMs(ms) {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Share of all test cases in the run that passed, in percent with one decimal. */
export const passRate = (run) => (run?.total ? Math.round((run.passed / run.total) * 1000) / 10 : 0);

/** Share of executed (passed + failed) test cases that passed. */
export const executedPassRate = (run) => {
  const executed = (run?.passed || 0) + (run?.failed || 0);
  return executed ? Math.round((run.passed / executed) * 1000) / 10 : 0;
};

/** Result series for charts, in fixed order. */
export const RESULT_SERIES = [
  { key: 'passed', label: 'Passed' },
  { key: 'failed', label: 'Failed' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'skipped', label: 'Skipped' },
];

/** Chart fills matching RESULT_BAR_COLORS (emerald-500, rose-500, orange-500, slate-500). */
export const RESULT_HEX = { passed: '#10b981', failed: '#f43f5e', blocked: '#f97316', skipped: '#64748b' };

/** Bar colours per result status (green / red / orange / grey). */
export const RESULT_BAR_COLORS = { PASSED: 'bg-emerald-500', FAILED: 'bg-rose-500', BLOCKED: 'bg-orange-500', SKIPPED: 'bg-slate-500' };
