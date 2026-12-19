import { Link } from 'react-router-dom';
import { Ban, CheckCircle2, FileDown, FolderPlus, PlayCircle, Sparkles, ThumbsDown, ThumbsUp, XCircle } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import { formatDateTime, formatRelativeTime } from '../../utils/format.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const FORMAT_NAMES = { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' };

/** Display of each real event type from GET /api/dashboard (activity). */
const TYPES = {
  'project-created': { icon: FolderPlus, tone: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', title: () => 'Project created' },
  'test-cases-generated': { icon: Sparkles, tone: 'bg-violet-500/10 text-violet-300 ring-violet-400/25', title: (e) => `${plural(e.count, 'test case')} generated` },
  'generation-failed': { icon: XCircle, tone: 'bg-rose-500/10 text-rose-300 ring-rose-400/25', title: () => 'Test case generation failed' },
  'test-cases-approved': { icon: ThumbsUp, tone: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25', title: (e) => `${plural(e.count, 'test case')} approved` },
  'test-cases-rejected': { icon: ThumbsDown, tone: 'bg-rose-500/10 text-rose-300 ring-rose-400/25', title: (e) => `${plural(e.count, 'test case')} rejected` },
  'run-completed': { icon: CheckCircle2, tone: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25', title: (e) => `RUN-${e.runId} completed` },
  'run-running': { icon: PlayCircle, tone: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', title: (e) => `RUN-${e.runId} running` },
  'run-failed': { icon: XCircle, tone: 'bg-rose-500/10 text-rose-300 ring-rose-400/25', title: (e) => `RUN-${e.runId} stopped with an error` },
  'run-cancelled': { icon: Ban, tone: 'bg-slate-500/10 text-slate-300 ring-slate-400/25', title: (e) => `RUN-${e.runId} cancelled` },
  'report-generated': { icon: FileDown, tone: 'bg-sky-500/10 text-sky-300 ring-sky-400/25', title: (e) => `RUN-${e.runId} report downloaded` },
};

function describe(e) {
  if (e.type.startsWith('run-') && e.detail) {
    const [p, f, b, s] = e.detail.split('/');
    return `${e.projectName} · ${plural(e.count, 'test case')}: ${p} passed, ${f} failed, ${b} blocked, ${s} skipped`;
  }
  if (e.type === 'report-generated') {
    const formats = String(e.detail || '').split(',').map((f) => FORMAT_NAMES[f] || f).join(', ');
    return `${e.projectName} · ${formats}`;
  }
  if (e.type === 'test-cases-generated' && e.detail) return `${e.projectName} · ${e.detail}`;
  return e.projectName;
}

/** Timeline of real events (projects, generations, reviews, runs, reports), newest first. */
export default function RecentActivity({ items, scopeLabel }) {
  return (
    <Card className="flex flex-col">
      <CardHeader title="Recent Activity" description={scopeLabel ? `Latest events · ${scopeLabel}` : 'Latest events'} />

      {items.length === 0 ? (
        <EmptyState title="No activity yet" description="Projects, test case reviews, test runs and reports will appear here." />
      ) : (
        <ol className="mt-4 max-h-[28rem] flex-1 overflow-y-auto px-5 pb-5">
          {items.map((item, index) => {
            const type = TYPES[item.type] || TYPES['project-created'];
            const Icon = type.icon;
            const isLast = index === items.length - 1;
            const title = type.title(item);
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {!isLast && <span className="absolute top-9 bottom-1 left-4 w-px bg-navy-700" aria-hidden="true" />}
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ${type.tone}`}>
                  <Icon size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-medium text-slate-100">
                      {item.runId ? (
                        <Link to={`/test-runs/${item.runId}`} className="hover:text-primary-300">
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                    </p>
                    <time dateTime={item.at} title={formatDateTime(new Date(item.at))} className="shrink-0 text-xs text-slate-500">
                      {formatRelativeTime(new Date(item.at).getTime())}
                    </time>
                  </div>
                  <p className="mt-0.5 text-sm text-slate-400">{describe(item)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
