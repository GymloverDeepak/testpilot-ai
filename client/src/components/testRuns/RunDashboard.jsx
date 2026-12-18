import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, FileSearch, SearchX } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import DataTable from '../ui/DataTable.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import LoadingState from '../ui/LoadingState.jsx';
import { RunCounters, ResultDistribution } from './RunProgress.jsx';
import ReportDownloads from './ReportDownloads.jsx';
import ResultStatusFilter from './ResultStatusFilter.jsx';
import { getTestRun } from '../../services/testRun.service.js';
import { getErrorMessage } from '../../services/apiErrors.js';
import { formatDateTime } from '../../utils/format.js';
import { formatMs, formatRunDuration } from '../../utils/testRunMeta.js';

/**
 * Summary of the project's latest finished run: totals, pass rate, distribution,
 * report downloads and its results with a status filter. Shows only stored results.
 */
export default function RunDashboard({ runId }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, error: '', run: null });
  const [status, setStatus] = useState('');

  useEffect(() => {
    let active = true;
    setState({ loading: true, error: '', run: null });
    setStatus('');
    getTestRun(runId)
      .then((run) => active && setState({ loading: false, error: '', run }))
      .catch((err) => active && setState({ loading: false, error: getErrorMessage(err), run: null }));
    return () => {
      active = false;
    };
  }, [runId]);

  const results = useMemo(() => (state.run?.results || []).filter((r) => !status || r.status === status), [state.run, status]);

  if (state.loading) return <Card><LoadingState label="Loading the latest execution..." className="py-8" /></Card>;
  if (state.error) {
    return (
      <Card className="p-5">
        <p role="alert" className="text-sm text-rose-200">{state.error}</p>
      </Card>
    );
  }
  const { run } = state;

  const columns = [
    { key: 'testCaseId', header: 'ID', className: 'font-mono text-xs whitespace-nowrap text-slate-300', render: (r) => `TC-${r.testCaseId}` },
    {
      key: 'title',
      header: 'Test case',
      primary: true,
      render: (r) => (
        <div className="min-w-56">
          <p className="font-medium text-slate-100">{r.title}</p>
          <p className="line-clamp-2 text-xs text-slate-500">
            {r.status === 'FAILED' ? r.actualResult : r.status === 'PASSED' ? r.scenarioTitle : r.reason}
          </p>
        </div>
      ),
    },
    { key: 'module', header: 'Module', hideOnMobile: true, className: 'text-xs text-slate-400', render: (r) => r.module || '—' },
    { key: 'status', header: 'Result', render: (r) => <StatusBadge status={`result-${r.status}`} /> },
    { key: 'durationMs', header: 'Duration', align: 'right', className: 'tabular-nums whitespace-nowrap', render: (r) => formatMs(r.durationMs) },
  ];

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Latest execution · RUN-{run.id} <StatusBadge status={`run-${run.status}`} />
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1.5">
            <CalendarClock size={14} aria-hidden="true" />
            {formatDateTime(new Date(run.startedAt).getTime())} · {formatRunDuration(run)} · {run.targetUrl}
          </span>
        }
        actions={
          <Button variant="secondary" size="sm" icon={FileSearch} onClick={() => navigate(`/test-runs/${run.id}`)}>
            View Detailed Report
          </Button>
        }
      />
      <div className="space-y-5 px-5 pb-5 sm:px-6 sm:pb-6">
        <RunCounters run={run} />
        <ResultDistribution run={run} />
        <div className="flex flex-col gap-3 rounded-xl border border-primary-400/20 bg-primary-500/5 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white">Download Test Report</p>
            <p className="text-xs text-slate-400">PDF with summary, all results and failure screenshots; Excel with Summary, Test Cases and Execution Logs sheets; CSV of every result.</p>
          </div>
          <ReportDownloads runId={run.id} disabled={run.status === 'running'} />
        </div>
        <div className="space-y-3">
          <ResultStatusFilter value={status} onChange={setStatus} results={run.results} />
          <div className="overflow-hidden rounded-xl border border-navy-700">
            <DataTable
              columns={columns}
              data={results}
              resetKey={status}
              caption={`Results of run ${run.id}`}
              emptyState={<EmptyState icon={SearchX} title="No results with this status" />}
            />
          </div>
        </div>
      </div>
    </Card>
  );
}
