import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, ListChecks, Loader2, Play, PlayCircle, XCircle } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import DataTable from '../components/ui/DataTable.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import RunProgress from '../components/testRuns/RunProgress.jsx';
import RunDashboard from '../components/testRuns/RunDashboard.jsx';
import { useProjects } from '../hooks/useProjects.js';
import { getExecutionPlan, getTestRun, listTestRuns, startTestRun } from '../services/testRun.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { formatDateTime } from '../utils/format.js';
import { formatRunDuration } from '../utils/testRunMeta.js';

const POLL_MS = 1500;

/** What will happen when the selected project's approved test cases run. */
function PlanCard({ plan, loading, error, onRun, onRunOne, starting, runBlocked, includeAll, onIncludeAll }) {
  if (loading) return <Card><LoadingState label="Checking approved test cases..." className="py-8" /></Card>;
  if (error) {
    return (
      <Card className="p-5">
        <p role="alert" className="flex items-start gap-2 text-sm text-rose-200">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
        </p>
      </Card>
    );
  }
  if (!plan) return null;
  const { counts, target, items } = plan;
  const runnable = target.supported && counts.approved > 0;

  return (
    <Card>
      <CardHeader
        title="Execution plan"
        description={
          target.supported ? (
            <>
              Target: {target.name} ({plan.project.applicationUrl}). Only approved test cases run, each in a new isolated Chromium browser.
              {target.description && <span className="mt-1 block text-xs text-slate-500">{target.description}</span>}
            </>
          ) : (
            target.message
          )
        }
        actions={
          <Button
            icon={starting ? undefined : Play}
            onClick={() => onRun()}
            disabled={!runnable || starting || runBlocked}
            title={
              !target.supported
                ? 'Automated execution is not available for this application URL.'
                : counts.approved === 0
                  ? 'No approved test cases yet. Approve test cases on the Test Cases page first.'
                  : runBlocked
                    ? 'A run is already in progress.'
                    : undefined
            }
          >
            {starting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {starting ? 'Starting...' : 'Run Approved Tests'}
          </Button>
        }
      />
      <div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {[
            ['Approved', counts.approved, 'text-white'],
            ['Will execute', counts.executable, 'text-primary-300'],
            ['Blocked (not applicable)', counts.blocked, 'text-amber-300'],
            ['Pending review (never run)', counts.pending, 'text-slate-300'],
            ['Rejected (never run)', counts.rejected, 'text-slate-300'],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-xl border border-navy-700 bg-navy-900/50 p-3">
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
            </div>
          ))}
        </dl>

        {runBlocked && <p className="text-sm text-slate-400">A run is in progress. Wait for it to finish before starting another.</p>}

        {target.supported && (
          <label className="flex items-start gap-2.5 text-sm text-slate-300">
            <input type="checkbox" checked={includeAll} onChange={(e) => onIncludeAll(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary-500" />
            <span>
              Include all {counts.approved + counts.pending + counts.rejected} test cases in the run report.
              <span className="block text-xs text-slate-500">
                Pending and rejected test cases are listed as Blocked (not applicable) or Skipped (not approved) with a reason. They are never executed.
              </span>
            </span>
          </label>
        )}

        {target.supported && counts.approved === 0 && (
          <div className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm text-amber-100">
            <p className="font-medium">No approved test cases yet.</p>
            <p className="mt-1 text-amber-100/80">
              Review the test cases and approve the ones you want to execute. Pending and rejected test cases are never run.
            </p>
            <Link to={`/test-cases?projectId=${plan.project.id}`} className="mt-2 inline-block font-medium text-primary-300 hover:underline">
              Review test cases →
            </Link>
          </div>
        )}

        {items.length > 0 && (
          <ul className="divide-y divide-navy-700/70 rounded-xl border border-navy-700">
            {items.map((item) => (
              <li key={item.testCaseId} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-start sm:gap-3">
                <span className="font-mono text-xs text-slate-500 sm:w-14 sm:pt-0.5">TC-{item.testCaseId}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100">{item.title}</p>
                  <p className="text-xs text-slate-400">
                    {item.action === 'run' ? `Automation: ${item.scenarioTitle}. ${item.verifies}` : item.reason}
                  </p>
                </div>
                {item.action === 'run' ? (
                  <span className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary-300">
                      <PlayCircle size={14} aria-hidden="true" /> Will execute
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onRunOne(item.testCaseId)}
                      disabled={starting || runBlocked}
                      title={`Run only TC-${item.testCaseId}`}
                    >
                      Run<span className="sr-only"> only TC-{item.testCaseId}</span>
                    </Button>
                  </span>
                ) : (
                  <StatusBadge status="result-BLOCKED" />
                )}
              </li>
            ))}
          </ul>
        )}

        {target.supported && target.features?.length > 0 && (
          <details className="rounded-xl border border-navy-700 p-3 text-sm">
            <summary className="cursor-pointer font-medium text-slate-200">What {target.name} supports</summary>
            <ul className="mt-2 space-y-1">
              {target.features.map((f) => (
                <li key={f.name} className="flex items-start gap-2 text-slate-400">
                  {f.supported ? (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-400" aria-label="Supported" />
                  ) : (
                    <XCircle size={14} className="mt-0.5 shrink-0 text-rose-400" aria-label="Not available" />
                  )}
                  {f.name}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}

export default function TestRunsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projects, loading: projectsLoading } = useProjects();
  const projectId = searchParams.get('projectId') || '';

  const [plan, setPlan] = useState({ loading: false, error: '', data: null });
  const [runs, setRuns] = useState({ loading: true, error: '', data: [] });
  const [activeRun, setActiveRun] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [startedNote, setStartedNote] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [includeAll, setIncludeAll] = useState(true);

  // Default to the first project when none is selected.
  useEffect(() => {
    if (!projectId && projects.length) setSearchParams({ projectId: String(projects[0].id) }, { replace: true });
  }, [projectId, projects, setSearchParams]);

  useEffect(() => {
    if (!projectId) return undefined;
    let active = true;
    // Never show or use another project's plan while this one loads.
    setPlan((p) => ({ loading: true, error: '', data: String(p.data?.project?.id) === projectId ? p.data : null }));
    getExecutionPlan(projectId)
      .then((data) => active && setPlan({ loading: false, error: '', data }))
      .catch((err) => active && setPlan({ loading: false, error: getErrorMessage(err), data: null }));
    return () => {
      active = false;
    };
  }, [projectId, reloadKey]);

  useEffect(() => {
    let active = true;
    listTestRuns()
      .then((data) => {
        if (!active) return;
        setRuns({ loading: false, error: '', data });
        const running = data.find((r) => r.status === 'running');
        if (running) setActiveRun((current) => current || running);
      })
      .catch((err) => active && setRuns({ loading: false, error: getErrorMessage(err), data: [] }));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // Messages about starting a run belong to the project they were shown for.
  useEffect(() => {
    setStartError('');
    setStartedNote('');
  }, [projectId]);

  // Live progress of the active run.
  const activeId = activeRun?.id;
  const activeRunning = activeRun?.status === 'running';
  useEffect(() => {
    if (!activeId || !activeRunning) return undefined;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const run = await getTestRun(activeId);
        if (!active) return;
        setActiveRun(run);
        if (run.status !== 'running') setReloadKey((k) => k + 1);
      } catch {
        /* keep polling; a transient error is shown on the next success */
      }
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeId, activeRunning]);

  // testCaseIds: run only these approved test cases; omitted: every approved test case of the project.
  const handleRun = useCallback(
    async (testCaseIds) => {
      if (starting || !projectId) return;
      if (String(plan.data?.project?.id) !== projectId) {
        setStartError('The execution plan of this project is still loading. Try again in a moment.');
        return;
      }
      setStarting(true);
      setStartError('');
      setStartedNote('');
      try {
        const options = testCaseIds?.length ? { testCaseIds } : { includeNotApproved: includeAll };
        const run = await startTestRun(projectId, options);
        setActiveRun(run);
        setStartedNote(
          `RUN-${run.id} started for ${run.projectName}: ${run.total} test case${run.total === 1 ? '' : 's'} ${testCaseIds?.length ? `(TC-${testCaseIds.join(', TC-')})` : ''}. Progress updates below.`
        );
        setReloadKey((k) => k + 1);
      } catch (err) {
        setStartError(`Could not start the run: ${getErrorMessage(err)}`);
        setReloadKey((k) => k + 1); // refresh the plan (e.g. a run started elsewhere, approvals changed)
      } finally {
        setStarting(false);
      }
    },
    [projectId, starting, includeAll, plan.data]
  );

  const projectOptions = useMemo(() => projects.map((p) => ({ value: String(p.id), label: p.name })), [projects]);
  const history = runs.data;
  // Newest finished run of the selected project, for the dashboard.
  const latestRun = useMemo(() => history.find((r) => String(r.projectId) === projectId && r.status !== 'running'), [history, projectId]);

  const columns = [
    {
      key: 'id',
      header: 'Run',
      primary: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs text-slate-300">RUN-{r.id}</p>
          <p className="text-sm font-medium text-slate-100">{r.projectName}</p>
        </div>
      ),
    },
    { key: 'startedAt', header: 'Started', className: 'whitespace-nowrap', render: (r) => formatDateTime(new Date(r.startedAt).getTime()) },
    { key: 'duration', header: 'Duration', className: 'tabular-nums', render: (r) => formatRunDuration(r) },
    { key: 'total', header: 'Total', align: 'right', className: 'tabular-nums' },
    { key: 'passed', header: 'Passed', align: 'right', className: 'tabular-nums text-emerald-300' },
    { key: 'failed', header: 'Failed', align: 'right', render: (r) => <span className={`tabular-nums ${r.failed ? 'text-rose-300' : 'text-slate-500'}`}>{r.failed}</span> },
    { key: 'blocked', header: 'Blocked', align: 'right', className: 'tabular-nums text-amber-300' },
    { key: 'skipped', header: 'Skipped', align: 'right', className: 'tabular-nums text-slate-400' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={`run-${r.status}`} /> },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (r) => (
        <Button variant="secondary" size="sm" onClick={() => navigate(`/test-runs/${r.id}`)}>
          View results<span className="sr-only"> of run {r.id}</span>
        </Button>
      ),
    },
  ];

  const runInProgress = Boolean(plan.data?.runInProgress) || activeRunning;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Test Runs"
        description="Run approved test cases in a real Chromium browser with Playwright and review the results, logs and failure screenshots."
      />

      <Card className="p-5">
        <label htmlFor="run-project" className="text-sm font-medium text-slate-200">
          Project
        </label>
        <select
          id="run-project"
          value={projectId}
          onChange={(e) => setSearchParams({ projectId: e.target.value })}
          disabled={projectsLoading || !projects.length}
          className="mt-1.5 h-11 w-full rounded-xl border border-navy-600 bg-navy-900 px-3 text-sm text-slate-100 sm:max-w-md"
        >
          {!projects.length && <option value="">{projectsLoading ? 'Loading projects...' : 'No projects yet'}</option>}
          {projectOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Card>

      {startError && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {startError}
        </p>
      )}

      {startedNote && !startError && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-primary-400/20 bg-primary-500/5 px-4 py-3 text-sm text-primary-100">
          <PlayCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {startedNote}
        </p>
      )}

      {/* A running run is always shown (one run at a time); a finished one only on its own project. */}
      {activeRun && (activeRunning || String(activeRun.projectId) === projectId) && (
        <RunProgress run={activeRun} onOpen={() => navigate(`/test-runs/${activeRun.id}`)} onDismiss={activeRunning ? undefined : () => setActiveRun(null)} />
      )}

      {latestRun && <RunDashboard key={latestRun.id} runId={latestRun.id} />}

      {projectId && (
        <PlanCard
          plan={plan.data}
          loading={plan.loading}
          error={plan.error}
          onRun={handleRun}
          onRunOne={(id) => handleRun([id])}
          starting={starting}
          runBlocked={runInProgress}
          includeAll={includeAll}
          onIncludeAll={setIncludeAll}
        />
      )}

      <Card>
        <CardHeader title="Execution history" description="Every run, newest first. Results are stored in the database." />
        <div className="border-t border-navy-700/70">
          {runs.loading ? (
            <LoadingState label="Loading runs..." className="py-8" />
          ) : runs.error ? (
            <p role="alert" className="p-5 text-sm text-rose-200">{runs.error}</p>
          ) : (
            <DataTable
              columns={columns}
              data={history}
              caption="Test run history"
              emptyState={<EmptyState icon={ListChecks} title="No test runs yet" description="Approve test cases, then select Run Approved Tests." />}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
