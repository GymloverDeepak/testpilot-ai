import { CheckCircle2, CircleSlash, Loader2, TriangleAlert, X, XCircle } from 'lucide-react';

import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import ProgressBar from '../ui/ProgressBar.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import { RESULT_BAR_COLORS, executedPassRate, formatRunDuration, passRate } from '../../utils/testRunMeta.js';

export const RUN_COUNTERS = [
  { key: 'passed', label: 'Passed', icon: CheckCircle2, tone: 'text-emerald-300' },
  { key: 'failed', label: 'Failed', icon: XCircle, tone: 'text-rose-300' },
  { key: 'blocked', label: 'Blocked', icon: TriangleAlert, tone: 'text-orange-300' },
  { key: 'skipped', label: 'Skipped', icon: CircleSlash, tone: 'text-slate-300' },
];

/** Totals of a run: total plus passed / failed / blocked / skipped. */
export function RunCounters({ run }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <div className="rounded-xl border border-navy-700 bg-navy-900/50 p-3">
        <dt className="text-xs text-slate-400">Total test cases</dt>
        <dd className="mt-1 text-xl font-semibold text-white tabular-nums">{run.total}</dd>
      </div>
      {RUN_COUNTERS.map(({ key, label, icon: Icon, tone }) => (
        <div key={key} className="rounded-xl border border-navy-700 bg-navy-900/50 p-3">
          <dt className="flex items-center gap-1.5 text-xs text-slate-400">
            <Icon size={13} className={tone} aria-hidden="true" /> {label}
          </dt>
          <dd className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{run[key]}</dd>
          {key === 'blocked' && run.notApprovedBlocked > 0 && (
            <p className="text-[11px] text-slate-500">{run.notApprovedBlocked} not approved, never executed</p>
          )}
          {key === 'skipped' && run.notApprovedSkipped > 0 && (
            <p className="text-[11px] text-slate-500">{run.notApprovedSkipped} not approved</p>
          )}
        </div>
      ))}
      <div className="rounded-xl border border-navy-700 bg-navy-900/50 p-3" title={`Passed of all test cases in the run. Of the executed ones (passed + failed): ${executedPassRate(run)}%.`}>
        <dt className="text-xs text-slate-400">Pass rate</dt>
        <dd className="mt-1 text-xl font-semibold text-white tabular-nums">{passRate(run)}%</dd>
        <p className="text-[11px] text-slate-500">{executedPassRate(run)}% of executed</p>
      </div>
    </dl>
  );
}

/** Live progress of a run (polled by the parent). */
export default function RunProgress({ run, onOpen, onDismiss }) {
  const done = run.completedCount ?? run.passed + run.failed + run.blocked + run.skipped;
  const running = run.status === 'running';
  return (
    <Card className="p-5" aria-live="polite">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {running && <Loader2 size={18} className="animate-spin text-primary-300" aria-hidden="true" />}
        <h2 className="text-base font-semibold text-white">
          RUN-{run.id} {running ? 'in progress' : 'finished'}
        </h2>
        <StatusBadge status={`run-${run.status}`} />
        <span className="text-xs text-slate-400">
          {run.projectName ? `${run.projectName} · ` : ''}
          {formatRunDuration(run)}
        </span>
        <div className="ml-auto flex gap-2">
          {onOpen && (
            <Button variant="secondary" size="sm" onClick={onOpen}>
              View results
            </Button>
          )}
          {onDismiss && (
            <Button variant="ghost" size="sm" onClick={onDismiss} aria-label="Hide this run summary">
              <X size={14} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      <ProgressBar value={run.total ? (done / run.total) * 100 : 0} label={`${done} of ${run.total} test cases finished`} />
      <div className="mt-4">
        <RunCounters run={run} />
      </div>
      {run.errorMessage && <p className="mt-3 text-sm text-rose-200">{run.errorMessage}</p>}
    </Card>
  );
}

/** One bar split by result status, with a legend. */
export function ResultDistribution({ run }) {
  const parts = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].map((s) => [s, run[s.toLowerCase()]]).filter(([, n]) => n > 0);
  if (!run.total) return null;
  return (
    <div>
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-navy-700" role="img" aria-label={parts.map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ')}>
        {parts.map(([s, n]) => (
          <div key={s} className={RESULT_BAR_COLORS[s]} style={{ width: `${(n / run.total) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
        {['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].map((s) => (
          <li key={s} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${RESULT_BAR_COLORS[s]}`} aria-hidden="true" />
            {s.charAt(0) + s.slice(1).toLowerCase()} {run[s.toLowerCase()]}
          </li>
        ))}
      </ul>
    </div>
  );
}
