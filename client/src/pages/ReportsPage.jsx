import { useMemo, useState } from 'react';
import { Download, FileSearch, FileText } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import DataTable from '../components/ui/DataTable.jsx';
import SearchInput from '../components/ui/SearchInput.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import Button from '../components/ui/Button.jsx';
import DemoBadge, { DemoNotice } from '../components/ui/DemoBadge.jsx';
import { demoReports } from '../data/demoData.js';
import { formatDateTime, formatPercent } from '../utils/format.js';

const DOWNLOAD_DISABLED_REASON = 'PDF report generation is added in a later phase';

/** Pass percentage as text plus a small bar. */
function PassRate({ ratio }) {
  const tone = ratio >= 0.95 ? 'bg-chart-pass' : ratio >= 0.85 ? 'bg-amber-400' : 'bg-chart-fail';
  return (
    <div className="flex items-center gap-3">
      <span className="w-12 text-sm font-medium text-slate-100 tabular-nums">{formatPercent(ratio)}</span>
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-navy-700" aria-hidden="true">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${ratio * 100}%` }} />
      </span>
    </div>
  );
}

export default function ReportsPage() {
  const [query, setQuery] = useState('');

  const reports = useMemo(() => {
    const q = query.trim().toLowerCase();
    return demoReports.filter(
      (r) => !q || r.id.toLowerCase().includes(q) || r.runId.toLowerCase().includes(q) || r.projectName.toLowerCase().includes(q)
    );
  }, [query]);

  const columns = [
    {
      key: 'id',
      header: 'Report',
      primary: true,
      render: (r) => (
        <span className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-500/10 text-primary-300 ring-1 ring-primary-400/20">
            <FileText size={17} aria-hidden="true" />
          </span>
          <span>
            <span className="block font-medium whitespace-nowrap text-slate-100">{r.id}</span>
            <span className="block text-xs text-slate-500">From {r.runId}</span>
          </span>
        </span>
      ),
    },
    { key: 'projectName', header: 'Project', className: 'whitespace-nowrap' },
    { key: 'executedAt', header: 'Execution date', className: 'whitespace-nowrap', render: (r) => formatDateTime(r.executedAt) },
    { key: 'passRate', header: 'Pass percentage', render: (r) => <PassRate ratio={r.passRate} /> },
    { key: 'total', header: 'Total tests', align: 'right', className: 'tabular-nums' },
    {
      key: 'download',
      header: '',
      align: 'right',
      render: (r) => (
        // Wrapper carries the tooltip, because disabled buttons do not show one.
        <span title={DOWNLOAD_DISABLED_REASON} className="inline-block">
          <Button variant="secondary" size="sm" icon={Download} disabled aria-label={`Download ${r.id} (${DOWNLOAD_DISABLED_REASON})`}>
            Download
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        badge={<DemoBadge />}
        description="Summaries of completed test runs. Downloadable PDF reports will be available here."
      />

      <DemoNotice>
        These report entries summarize sample test runs. No report files exist yet, so downloads are disabled until
        report generation is implemented.
      </DemoNotice>

      <Card>
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search by report, run or project..."
            className="sm:max-w-sm sm:flex-1"
          />
          <span className="text-sm text-slate-400" aria-live="polite">
            {reports.length} {reports.length === 1 ? 'report' : 'reports'}
          </span>
        </div>
        <div className="border-t border-navy-700/70">
          <DataTable
            columns={columns}
            data={reports}
            caption="Test reports"
            emptyState={
              <EmptyState
                icon={FileSearch}
                title={query ? 'No matching reports' : 'No reports yet'}
                description={
                  query
                    ? 'Try a different search term.'
                    : 'A report is created for every completed test run.'
                }
                action={
                  query && (
                    <Button variant="secondary" onClick={() => setQuery('')}>
                      Clear search
                    </Button>
                  )
                }
              />
            }
          />
        </div>
      </Card>
    </div>
  );
}
