import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  FolderKanban,
  FolderOpen,
  Gauge,
  ListChecks,
  MinusCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import FilterSelect from '../components/ui/FilterSelect.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import TestTrendsChart from '../components/dashboard/TestTrendsChart.jsx';
import ProjectComparison from '../components/dashboard/ProjectComparison.jsx';
import DistributionBar from '../components/dashboard/DistributionBar.jsx';
import RecentProjects from '../components/dashboard/RecentProjects.jsx';
import RecentActivity from '../components/dashboard/RecentActivity.jsx';
import { useProjects } from '../hooks/useProjects.js';
import { getDashboard } from '../services/dashboard.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { formatDateTime, formatNumber } from '../utils/format.js';
import { RESULT_HEX } from '../utils/testRunMeta.js';

// Refresh while the page is open so finished runs and review actions show up without a reload.
const REFRESH_MS = 10000;

const REVIEW_HEX = { PENDING: '#f59e0b', APPROVED: '#10b981', REJECTED: '#f43f5e' };

const sameScope = (data, projectId) => data && String(data.projectId ?? '') === projectId;

export default function DashboardPage() {
  const { projects, loading: projectsLoading, error: projectsError } = useProjects();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = searchParams.get('projectId') || '';
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Load (and reload) the statistics of the selected scope. Data of another scope is never shown.
  useEffect(() => {
    let active = true;
    setState((s) => (sameScope(s.data, projectId) ? { ...s, loading: true } : { loading: true, error: '', data: null }));
    getDashboard(projectId)
      .then((data) => active && setState({ loading: false, error: '', data }))
      .catch(
        (err) => active && setState((s) => ({ loading: false, error: getErrorMessage(err), data: sameScope(s.data, projectId) ? s.data : null }))
      );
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

  const projectOptions = useMemo(() => projects.map((p) => ({ value: String(p.id), label: `#${p.id} – ${p.name}` })), [projects]);
  const selectedName = projects.find((p) => String(p.id) === projectId)?.name;
  const scopeLabel = projectId ? selectedName || `Project #${projectId}` : 'All projects';
  const d = sameScope(state.data, projectId) ? state.data : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Live overview of your projects, test case reviews and Playwright test runs, read from the database."
        actions={
          <Button as={Link} to="/projects/new" icon={Plus}>
            New Project
          </Button>
        }
      />

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-sm font-medium text-slate-200">Project</span>
          <FilterSelect
            label="Show statistics for"
            value={projectId}
            onChange={(value) => setSearchParams(value ? { projectId: value } : {})}
            options={projectOptions}
            allLabel="All projects"
            className="sm:w-80"
          />
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          {d && <span aria-live="polite">Updated {formatDateTime(new Date(d.generatedAt))}</span>}
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={refresh} disabled={state.loading}>
            Refresh
          </Button>
        </div>
      </Card>

      {projectsError && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Could not load the project list: {projectsError}
        </p>
      )}
      {state.error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Could not load dashboard statistics: {state.error}
            {d ? ' The figures below are from the last successful load.' : ''}
          </span>
        </p>
      )}

      {!d && state.loading && <LoadingState label="Loading dashboard statistics..." />}

      {d && <DashboardContent d={d} scopeLabel={scopeLabel} projects={projects} projectsLoading={projectsLoading} projectsError={projectsError} />}
    </div>
  );
}

function DashboardContent({ d, scopeLabel, projects, projectsLoading, projectsError }) {
  const n = formatNumber;
  const { results, review, latest, runs } = d;
  const latestRun = runs.latest;

  return (
    <>
      <section aria-labelledby="projects-heading" className="space-y-3">
        <h2 id="projects-heading" className="text-sm font-semibold text-slate-300">
          Projects · {scopeLabel}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total Projects" value={n(d.projects.total)} icon={FolderKanban} tone="primary" hint={d.projectId ? 'Selected project' : 'Saved projects'} />
          <StatCard label="Active Projects" value={n(d.projects.active)} icon={FolderOpen} tone="violet" hint={`With a test run in the last ${d.projects.activeDays} days`} />
          <StatCard
            label="Test Cases"
            value={n(review.total)}
            icon={ListChecks}
            tone="primary"
            hint={d.projects.list.length > 1 ? d.projects.list.map((p) => `#${p.id}: ${p.testCases}`).join(' · ') : 'Generated with Gemini'}
          />
          <StatCard label="Test Runs" value={n(runs.total)} icon={PlayCircle} tone="violet" hint={runs.running ? `${runs.running} running now` : `${n(runs.completed)} completed`} />
        </div>
      </section>

      <section aria-labelledby="review-heading" className="space-y-3">
        <h2 id="review-heading" className="text-sm font-semibold text-slate-300">
          Review status (test cases)
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Pending Review" value={n(review.PENDING)} icon={Clock} tone="warning" hint="Waiting for a decision" />
          <StatCard label="Approved" value={n(review.APPROVED)} icon={ThumbsUp} tone="success" hint="Run by Playwright" />
          <StatCard label="Rejected" value={n(review.REJECTED)} icon={ThumbsDown} tone="danger" hint="Never run" />
        </div>
      </section>

      <section aria-labelledby="results-heading" className="space-y-3">
        <h2 id="results-heading" className="text-sm font-semibold text-slate-300">
          Execution results (every result of every run)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard
            label="Pass Rate"
            value={results.passRate === null ? '—' : `${results.passRate}%`}
            icon={Gauge}
            tone="primary"
            hint={`${n(results.PASSED)} passed of ${n(results.passRateDenominator)} passed + failed`}
          />
          <StatCard label="Passed" value={n(results.PASSED)} icon={CheckCircle2} tone="success" hint={`of ${n(results.total)} results`} />
          <StatCard label="Failed" value={n(results.FAILED)} icon={XCircle} tone="danger" hint="Expected behaviour not met" />
          <StatCard
            label="Blocked"
            value={n(results.BLOCKED)}
            icon={Ban}
            tone="warning"
            hint={results.notApproved ? `${n(results.notApproved)} of them: not approved, never executed` : 'Could not be verified'}
          />
          <StatCard label="Skipped" value={n(results.SKIPPED)} icon={MinusCircle} tone="primary" hint="Not executed" />
        </div>
        <p className="text-xs text-slate-500">
          {n(results.total)} stored results in {n(runs.total)} runs; {n(results.executedInBrowser)} were executed in the browser. Pass rate = passed ÷ (passed + failed);
          blocked and skipped results are never counted as passed.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-slate-200">Pass vs Fail vs Blocked</h3>
          <p className="mt-0.5 mb-4 text-xs text-slate-500">All results of all runs</p>
          <DistributionBar
            label="Execution results"
            emptyText="No test runs yet."
            parts={[
              { key: 'passed', label: 'Passed', value: results.PASSED, color: RESULT_HEX.passed },
              { key: 'failed', label: 'Failed', value: results.FAILED, color: RESULT_HEX.failed },
              { key: 'blocked', label: 'Blocked', value: results.BLOCKED, color: RESULT_HEX.blocked },
              { key: 'skipped', label: 'Skipped', value: results.SKIPPED, color: RESULT_HEX.skipped },
            ]}
          />
        </Card>
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-slate-200">Latest result per test case</h3>
          <p className="mt-0.5 mb-4 text-xs text-slate-500">
            Most recent run of each test case; {n(latest.neverExecuted)} of {n(review.total)} never executed
          </p>
          <DistributionBar
            label="Latest result per test case"
            emptyText="No test case has been executed yet."
            parts={[
              { key: 'passed', label: 'Passed', value: latest.PASSED, color: RESULT_HEX.passed },
              { key: 'failed', label: 'Failed', value: latest.FAILED, color: RESULT_HEX.failed },
              { key: 'blocked', label: 'Blocked', value: latest.BLOCKED, color: RESULT_HEX.blocked },
              { key: 'skipped', label: 'Skipped', value: latest.SKIPPED, color: RESULT_HEX.skipped },
            ]}
          />
        </Card>
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-slate-200">Approved vs Rejected vs Pending</h3>
          <p className="mt-0.5 mb-4 text-xs text-slate-500">Review status of {n(review.total)} test cases</p>
          <DistributionBar
            label="Review status"
            emptyText="No test cases yet."
            parts={[
              { key: 'approved', label: 'Approved', value: review.APPROVED, color: REVIEW_HEX.APPROVED },
              { key: 'rejected', label: 'Rejected', value: review.REJECTED, color: REVIEW_HEX.REJECTED },
              { key: 'pending', label: 'Pending', value: review.PENDING, color: REVIEW_HEX.PENDING },
            ]}
          />
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Latest Run"
          description={latestRun ? `${latestRun.projectName} · ${latestRun.targetUrl}` : 'No test runs yet'}
          actions={
            latestRun && (
              <Button as={Link} to={`/test-runs/${latestRun.id}`} variant="secondary" size="sm">
                View details
              </Button>
            )
          }
        />
        {latestRun ? (
          <dl className="grid gap-4 px-5 pt-4 pb-5 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <dt className="text-xs text-slate-500">Run ID</dt>
              <dd className="mt-1 flex items-center gap-2 font-medium text-slate-100">
                RUN-{latestRun.id} <StatusBadge status={`run-${latestRun.status}`} />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Started</dt>
              <dd className="mt-1 text-slate-200">{formatDateTime(new Date(latestRun.startedAt))}</dd>
            </div>
            {['passed', 'failed', 'blocked'].map((k) => (
              <div key={k}>
                <dt className="text-xs text-slate-500 capitalize">{k}</dt>
                <dd className="mt-1 font-medium text-slate-100 tabular-nums">
                  {latestRun[k]} <span className="text-xs font-normal text-slate-500">of {latestRun.total}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="px-5 pt-4 pb-5 text-sm text-slate-500">Run approved test cases on the Test Runs page to see results here.</p>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TestTrendsChart runs={d.history} />
        </div>
        <RecentActivity items={d.activity} scopeLabel={scopeLabel} />
      </div>

      <ProjectComparison projects={d.projects.list} />

      {!d.projectId && (
        <RecentProjects
          projects={projects}
          loading={projectsLoading}
          error={projectsError}
          lastRuns={Object.fromEntries(d.projects.list.map((p) => [p.id, p.lastRunAt]))}
        />
      )}
    </>
  );
}
