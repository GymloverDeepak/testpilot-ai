import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import useBackendHealth from '../hooks/useBackendHealth.js';

const STYLES = {
  loading: { icon: Loader2, box: 'border-navy-600 bg-navy-800 text-slate-300', dot: 'bg-slate-400', spin: true },
  online: { icon: CheckCircle2, box: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  offline: { icon: XCircle, box: 'border-rose-400/25 bg-rose-500/10 text-rose-300', dot: 'bg-rose-400' },
};

const SHORT_LABEL = { loading: 'Checking API', online: 'API online', offline: 'API offline' };

/**
 * Shows whether the Express backend is reachable, using GET /api/health
 * (re-checked every 30 seconds).
 * - variant="full": the full health message (Phase 1 behaviour)
 * - variant="compact": short pill for the header; the full message is the tooltip
 */
export default function BackendStatus({ variant = 'full' }) {
  const { status, message } = useBackendHealth();
  const style = STYLES[status];

  if (variant === 'compact') {
    return (
      <span
        role="status"
        title={message}
        className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium ${style.box}`}
      >
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {status === 'online' && (
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none ${style.dot}`}
            />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${style.dot}`} />
        </span>
        <span className="hidden sm:inline">{SHORT_LABEL[status]}</span>
        <span className="sr-only">{message}</span>
      </span>
    );
  }

  const Icon = style.icon;
  return (
    <div role="status" className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium ${style.box}`}>
      <Icon size={16} className={style.spin ? 'animate-spin' : ''} aria-hidden="true" />
      {message}
    </div>
  );
}
