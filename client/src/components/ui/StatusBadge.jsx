import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CircleDashed,
  CircleSlash,
  Clock,
  Loader2,
  PlugZap,
  XCircle,
} from 'lucide-react';

// Every status pairs a color with an icon and a text label, so meaning never relies on color alone.
const STATUSES = {
  // Test case / test run results
  pass: { label: 'PASS', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  fail: { label: 'FAIL', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  pending: { label: 'PENDING', icon: Clock, className: 'bg-amber-500/10 text-amber-300 ring-amber-400/25' },
  skipped: { label: 'SKIPPED', icon: CircleSlash, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  running: { label: 'RUNNING', icon: Loader2, className: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', spin: true },

  // Project health
  healthy: { label: 'Healthy', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  attention: { label: 'Needs attention', icon: AlertTriangle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  'not-run': { label: 'Not tested', icon: CircleDashed, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  archived: { label: 'Archived', icon: Archive, className: 'bg-slate-500/10 text-slate-400 ring-slate-500/25' },

  // Integrations
  connected: { label: 'Connected', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'not-connected': { label: 'Not connected', icon: PlugZap, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  offline: { label: 'Offline', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },

  // Saved projects: repository status (from the API's repositoryStatus)
  'repo-connected': { label: 'Repository connected', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'repo-partial': { label: 'Analysis incomplete', icon: AlertTriangle, className: 'bg-amber-500/10 text-amber-300 ring-amber-400/25' },
  'repo-failed': { label: 'Repository error', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  'repo-pending': { label: 'Pending', icon: Clock, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },

  // Test case review (from reviewStatus)
  'review-PENDING': { label: 'Pending review', icon: Clock, className: 'bg-amber-500/10 text-amber-300 ring-amber-400/25' },
  'review-APPROVED': { label: 'Approved', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'review-REJECTED': { label: 'Rejected', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },

  // AI generation (from generation status)
  'generation-running': { label: 'Generating', icon: Loader2, className: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', spin: true },
  'generation-completed': { label: 'Completed', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'generation-failed': { label: 'Failed', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },

  // Test runs (from run status) and test results (from result status)
  'run-running': { label: 'Running', icon: Loader2, className: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', spin: true },
  'run-completed': { label: 'Completed', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'run-failed': { label: 'Run error', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  'run-cancelled': { label: 'Cancelled', icon: CircleSlash, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  'result-QUEUED': { label: 'Queued', icon: Clock, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  'result-RUNNING': { label: 'Running', icon: Loader2, className: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', spin: true },
  'result-PASSED': { label: 'Passed', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'result-FAILED': { label: 'Failed', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  'result-BLOCKED': { label: 'Blocked', icon: AlertTriangle, className: 'bg-orange-500/10 text-orange-300 ring-orange-400/25' },
  'result-SKIPPED': { label: 'Skipped', icon: CircleSlash, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },

  // Document text extraction (from extractedTextStatus)
  'text-completed': { label: 'Text extracted', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' },
  'text-truncated': { label: 'Text truncated', icon: AlertTriangle, className: 'bg-amber-500/10 text-amber-300 ring-amber-400/25' },
  'text-empty': { label: 'No text found', icon: CircleDashed, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
  'text-failed': { label: 'Extraction failed', icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25' },
  'text-pending': { label: 'Processing', icon: Clock, className: 'bg-slate-500/10 text-slate-300 ring-slate-400/25' },
};

/** Repository statuses of saved projects. */
export const REPOSITORY_STATUS_OPTIONS = ['connected', 'partial'].map((value) => ({
  value,
  label: STATUSES[`repo-${value}`].label,
}));

export default function StatusBadge({ status, label, className = '' }) {
  const config = STATUSES[status] || STATUSES.pending;
  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset ${config.className} ${className}`}
    >
      <Icon size={12} className={config.spin ? 'animate-spin' : ''} aria-hidden="true" />
      {label || config.label}
    </span>
  );
}
