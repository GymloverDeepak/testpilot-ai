import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, SearchX, StopCircle } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import DataTable from '../components/ui/DataTable.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import { DetailRow } from '../components/ui/Modal.jsx';
import RunProgress, { ResultDistribution } from '../components/testRuns/RunProgress.jsx';
import ReportDownloads from '../components/testRuns/ReportDownloads.jsx';
import ResultStatusFilter from '../components/testRuns/ResultStatusFilter.jsx';
import TestResultModal from '../components/testRuns/TestResultModal.jsx';
import { cancelTestRun, getTestRun } from '../services/testRun.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { formatDateTime } from '../utils/format.js';
import { formatMs } from '../utils/testRunMeta.js';

const POLL_MS = 1500;

export default function TestRunDetailsPage() {
  const { runId } = useParams();
  const [state, setState] = useState({ loading: true, error: '', run: null });
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState('');

  const running = state.run?.status === 'running';

  // Load once per run id, then poll while the run is in progress.
  useEffect(() => {
    let active = true;
    const load = () =>
      getTestRun(runId)
        .then((run) => active && setState({ loading: false, error: '', run }))
        .catch((err) => active && setState((s) => ({ loading: false, error: getErrorMessage(err), run: s.run })));
    load();
    const timer = running ? setInterval(load, POLL_MS) : null;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [runId, running]);

  const results = useMemo(
    () => (state.run?.results || []).filter((r) => !status || r.status === status),
    [state.run, status]
  );

  if (state.loading) return <LoadingState label="Loading test run..." className="py-16" />;
  if (!state.run) {
    return (
      <EmptyState
        icon={SearchX}
        title="Test run not found"
        description={state.error || 'This run does not exist.'}
        action={<Button as={Link} to="/test-runs" variant="secondary">Back to Test Runs</Button>}
      />
    );
  }

  const { run } = state;
  const cancel = async () => {
    setCancelling(true);
    setMessage('');
    try {
      await cancelTestRun(run.id);
      setMessage('Cancellation requested. The current test finishes, the rest are skipped.');
    } catch (err) {
      setMessage(getErrorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  const columns = [
    { key: 'testCaseId', header: 'ID', className: 'font-mono text-xs whitespace-nowrap text-slate-300', render: (r) => `TC-${r.testCaseId}` },
    {
      key: 'title',
      header: 'Test case',
      primary: true,
      render: (r) => (
        <div className="min-w-56">
          <p className="font-medium text-slate-100">{r.title}</p>
          <p className="line-clamp-2 text-xs text-slate-500">{r.status === 'BLOCKED' || r.status === 'SKIPPED' ? r.reason : r.scenarioTitle}</p>
        </div>
      ),
    },
    { key: 'module', header: 'Module', hideOnMobile: true, className: 'text-xs text-slate-400', render: (r) => r.module || '—' },
    { key: 'status', header: 'Result', render: (r) => <StatusBadge status={`result-${r.status}`} /> },
    { key: 'durationMs', header: 'Duration', align: 'right', className: 'tabular-nums whitespace-nowrap', render: (r) => formatMs(r.durationMs) },
    {
      key: 'screenshot',
      header: 'Screenshot',
      hideOnMobile: true,
      render: (r) => (r.hasScreenshot ? <Camera size={16} className="text-slate-300" aria-label="Has screenshot" /> : <span className="text-slate-600">—</span>),
    },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (r) => (
        <Button variant="secondary" size="sm" onClick={() => setSelected(r)}>
          Details<span className="sr-only"> for TC-{r.testCaseId}</span>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Link to={`/test-runs?projectId=${run.projectId}`} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200">
        <ArrowLeft size={14} aria-hidden="true" /> Test Runs
      </Link>
      <PageHeader
        title={`Test run RUN-${run.id}`}
        description={`${run.projectName} · ${run.targetUrl}`}
        actions={
          running && (
            <Button variant="danger" icon={StopCircle} onClick={cancel} disabled={cancelling || run.cancelRequested}>
              {run.cancelRequested ? 'Cancelling...' : 'Cancel run'}
            </Button>
          )
        }
      />
      {message && <p role="status" className="text-sm text-slate-300">{message}</p>}

      <RunProgress run={run} />

      <Card className="p-5">
        <ResultDistribution run={run} />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-white">Download Test Report</h2>
            <p className="text-xs text-slate-400">
              {running
                ? 'Reports are available when the run has finished.'
                : 'PDF with summary, all results and failure screenshots; Excel with Summary, Test Cases and Execution Logs sheets; CSV of every result.'}
            </p>
          </div>
          <ReportDownloads runId={run.id} disabled={running} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Run details" />
        <dl className="divide-y divide-navy-700/70 px-5 pb-4 sm:px-6">
          <DetailRow label="Browser">Chromium{run.settings?.headless === false ? '' : ' (headless)'}</DetailRow>
          <DetailRow label="Started">{formatDateTime(new Date(run.startedAt).getTime())}</DetailRow>
          <DetailRow label="Finished">{run.completedAt ? formatDateTime(new Date(run.completedAt).getTime()) : '—'}</DetailRow>
          <DetailRow label="Timeouts">
            action {formatMs(run.settings?.actionTimeoutMs)}, navigation {formatMs(run.settings?.navigationTimeoutMs)}, per test {formatMs(run.settings?.testTimeoutMs)}
          </DetailRow>
        </dl>
      </Card>

      <Card>
        <CardHeader
          title="Results"
          description="Select a result for its checks, error details, logs and screenshot."
        />
        <div className="px-5 pb-4 sm:px-6">
          <ResultStatusFilter value={status} onChange={setStatus} results={run.results} />
        </div>
        <div className="border-t border-navy-700/70">
          <DataTable
            columns={columns}
            data={results}
            pageSize={15}
            resetKey={status}
            caption={`Results of run ${run.id}`}
            emptyState={<EmptyState icon={SearchX} title="No results with this status" />}
          />
        </div>
      </Card>

      {selected && <TestResultModal result={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
