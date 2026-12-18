import { CheckCircle2, FolderPlus, XCircle } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import DemoBadge from '../ui/DemoBadge.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import { formatDateTime, formatRelativeTime } from '../../utils/format.js';

const TYPES = {
  'run-passed': { icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25', label: 'Passed' },
  'run-failed': { icon: XCircle, className: 'bg-rose-500/10 text-rose-300 ring-rose-400/25', label: 'Failed' },
  'project-created': { icon: FolderPlus, className: 'bg-primary-500/10 text-primary-300 ring-primary-400/25', label: 'Project' },
};

/** Timeline of the latest testing events. */
export default function RecentActivity({ items }) {
  return (
    <Card className="flex flex-col">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Recent Activity <DemoBadge />
          </span>
        }
        description="Latest testing events"
      />

      {items.length === 0 ? (
        <EmptyState title="No activity yet" description="Test runs and project changes will appear here." />
      ) : (
        <ol className="mt-4 flex-1 px-5 pb-5">
          {items.map((item, index) => {
            const type = TYPES[item.type];
            const Icon = type.icon;
            const isLast = index === items.length - 1;
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {!isLast && <span className="absolute top-9 bottom-1 left-4 w-px bg-navy-700" aria-hidden="true" />}
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ${type.className}`}>
                  <Icon size={15} aria-hidden="true" />
                  <span className="sr-only">{type.label}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-medium text-slate-100">{item.title}</p>
                    <time
                      dateTime={new Date(item.timestamp).toISOString()}
                      title={formatDateTime(item.timestamp)}
                      className="shrink-0 text-xs text-slate-500"
                    >
                      {formatRelativeTime(item.timestamp)}
                    </time>
                  </div>
                  <p className="mt-0.5 text-sm text-slate-400">{item.description}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
