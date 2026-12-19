import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Eye, FileSearch, FileText, RefreshCw } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import DataTable from '../components/ui/DataTable.jsx';
import SearchInput from '../components/ui/SearchInput.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import Button from '../components/ui/Button.jsx';
import FilterSelect from '../components/ui/FilterSelect.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import ReportDownloads from '../components/testRuns/ReportDownloads.jsx';
import { useProjects } from '../hooks/useProjects.js';
import { listTestRuns } from '../services/testRun.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { formatDateTime } from '../utils/format.js';
import { executedPassRate, formatRunDuration, RESULT_BAR_COLORS } from '../utils/testRunMeta.js';

const REFRESH_MS = 10000;

/** Passed / failed / blocked / skipped counts with a small proportional bar. */
function ResultCounts({ run }) {
  const parts = [
    ['PASSED', run.passed, 'text-emerald-300'],
    ['FAILED', run.failed, 'text-rose-300'],
    ['BLOCKED', run.blocked, 'text-orange-300'],
    ['SKIPPED', run.skipped, 'text-slate-300'],
  ];
  return (
    <div className="min-w-44">
      <div className="flex flex-wrap gap-x-3 text-xs tabular-nums">
        <span className="text-slate-300">Total {run.total}</span>
        {parts.map(([s, n, tone]) => (
          <span key={s} className={tone} title={s.toLowerCase()}>
            {s.charAt(0)}
            {s.slice(1).toLowerCase()} {n}
          </span>
        ))}
      </div>
      {run.total > 0 && (
        <div className="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-navy-700" aria-hidden="true">
          {parts
            .filter(([, n]) => n > 0)
            .map(([s, n]) => (
              <span key={s} className={RESULT_BAR_COLORS[s]} style={{ width: `${(n / run.total) * 100}%` }} />
            ))}
        </div>
      )}
      {run.notApprovedBlocked + run.notApprovedSkipped > 0 && (
        <p className="mt-1 text-xs text-slate-500">
          {run.notApprovedBlocked + run.notApprovedSkipped} not approved (recorded, never executed)
        </p>
      )}
    </div>
  );
}

function PassRate({ run }) {
  const executed = run.passed + run.failed;
  if (!executed) return <span className="text-sm text-slate-500" title="No test case passed or failed">—</span>;
  return (
    <span className="block text-sm whitespace-nowrap">
      <span className="font-medium text-slate-100 tabular-nums">{executedPassRate(run)}%</span>
      <span className="block text-xs text-slate-500">
        {run.passed} of {executed} passed + failed
      </span>
    </span>
  );
}

export default function ReportsPage() {
  const { projects, loading: projectsLoading, error: projectsError } = useProjects();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = searchParams.get('projectId') || '';
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ loading: true, error: '', runs: [], projectId: null });
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Real runs from SQLite, filtered by project on the server. Never falls back to other data.
  useEffect(() => {
    let active = true;
    setState((s) => (s.projectId === projectId ? { ...s, loading: true } : { loading: true, error: '', runs: [], projectId }));
    listTestRuns(projectId || undefined)
      .then((runs) => active && setState({ loading: false, error: '', runs, projectId }))
      .catch((err) => active && setState((s) => ({ ...s, loading: false, error: getErrorMessage(err), runs: s.projectId === projectId ? s.runs : [], projectId })));
    return () => {
      active = false;
    };
  }, [projectId, refreshKey]);

  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), REFRESH_MS);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const runs = state.projectId === projectId ? state.runs : [];
  const reports = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^run-/, '');
    return runs.filter(
      (r) => !q || String(r.id) === q || r.projectName?.toLowerCase().includes(q) || r.targetUrl.toLowerCase().includes(q)
    );
  }, [runs, query]);

  const projectOptions = useMemo(() => projects.map((p) => ({ value: String(p.id), label: `#${p.id} – ${p.name}` })), [projects]);
  const selectedName = projects.find((p) => String(p.id) === projectId)?.name;

  const columns = [
    {
      key: 'id',
      header: 'Run',
      primary: true,
      render: (r) => (
        <span className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-500/10 text-primary-300 ring-1 ring-primary-400/20">
            <FileText size={17} aria-hidden="true" />
          </span>
          <span>
            <Link to={`/test-runs/${r.id}`} className="block font-medium whitespace-nowrap text-slate-100 hover:text-primary-300">
              RUN-{r.id}
            </Link>
            <StatusBadge status={`run-${r.status}`} />
          </span>
        </span>
      ),
    },
    {
      key: 'projectName',
      header: 'Project / target',
      render: (r) => (
        <span className="block max-w-64">
          <span className="block truncate text-slate-200">
            #{r.projectId} {r.projectName}
          </span>
          <span className="block truncate text-xs text-slate-500" title={r.targetUrl}>
            {r.targetUrl}
          </span>
        </span>
      ),
    },
    {
      key: 'startedAt',
      header: 'Executed',
      className: 'whitespace-nowrap',
      render: (r) => (
        <span className="block text-sm">
          <span className="block text-slate-200">{formatDateTime(new Date(r.startedAt))}</span>
          <span className="block text-xs text-slate-500">Duration {formatRunDuration(r)}</span>
        </span>
      ),
    },
    { key: 'results', header: 'Results', render: (r) => <ResultCounts run={r} /> },
    { key: 'passRate', header: 'Pass rate', render: (r) => <PassRate run={r} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex flex-col items-end gap-2">
          <Button as={Link} to={`/test-runs/${r.id}`} variant="secondary" size="sm" icon={Eye}>
            View details
          </Button>
          <ReportDownloads runId={r.id} disabled={r.status === 'running'} className="justify-end" />
        </div>
      ),
    },
  ];

  let emptyState;
  if (state.error) {
    emptyState = (
      <EmptyState
        icon={AlertTriangle}
        title="Reports could not be loaded"
        description={state.error}
        action={
          <Button variant="secondary" icon={RefreshCw} onClick={refresh}>
            Try again
          </Button>
        }
      />
    );
  } else if (query) {
    emptyState = (
      <EmptyState
        icon={FileSearch}
        title="No matching reports"
        description="Try a different search term."
        action={
          <Button variant="secondary" onClick={() => setQuery('')}>
            Clear search
          </Button>
        }
      />
    );
  } else {
    emptyState = (
      <EmptyState
        icon={FileSearch}
        title={projectId ? `No test runs for ${selectedName || `project #${projectId}`} yet` : 'No test runs yet'}
        description="A report is available for every test run. Run approved test cases on the Test Runs page."
        action={
          <Button as={Link} to={projectId ? `/test-runs?projectId=${projectId}` : '/test-runs'} variant="secondary">
            Go to Test Runs
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Execution reports of real Playwright test runs, read from the database. Open a run for expected vs actual results, reasons, logs and screenshots, or download it as PDF, Excel or CSV."
      />

      {projectsError && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Could not load the project list: {projectsError}
        </p>
      )}
      {state.error && runs.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Could not refresh the reports: {state.error}. The list below is from the last successful load.
        </p>
      )}

      <Card>
        <div className="flex flex-col gap-3 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <FilterSelect
              label="Project"
              value={projectId}
              onChange={(value) => setSearchParams(value ? { projectId: value } : {})}
              options={projectOptions}
              allLabel={projectsLoading ? 'Loading projects...' : 'All projects'}
              className="sm:w-72"
            />
            <SearchInput value={query} onChange={setQuery} placeholder="Search by run ID, project or URL..." className="sm:w-72" />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-400" aria-live="polite">
              {state.loading && !runs.length ? 'Loading...' : `${reports.length} ${reports.length === 1 ? 'report' : 'reports'}`}
            </span>
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={refresh} disabled={state.loading}>
              Refresh
            </Button>
          </div>
        </div>
        <div className="border-t border-navy-700/70">
          {state.loading && !runs.length && !state.error ? (
            <LoadingState label="Loading reports..." className="py-12" />
          ) : (
            <DataTable columns={columns} data={reports} caption="Test run reports" emptyState={emptyState} resetKey={projectId} />
          )}
        </div>
      </Card>
    </div>
  );
}
