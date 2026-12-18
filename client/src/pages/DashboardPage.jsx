import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, FolderKanban, ListChecks, Plus, PlayCircle, ThumbsDown, ThumbsUp, XCircle } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import Button from '../components/ui/Button.jsx';
import DemoBadge, { DemoNotice } from '../components/ui/DemoBadge.jsx';
import TestTrendsChart from '../components/dashboard/TestTrendsChart.jsx';
import RecentProjects from '../components/dashboard/RecentProjects.jsx';
import RecentActivity from '../components/dashboard/RecentActivity.jsx';
import { useProjects } from '../hooks/useProjects.js';
import { getTestCaseCounts } from '../services/testCase.service.js';
import { demoActivity, demoTestRuns } from '../data/demoData.js';
import { percentChange, runsInLastDays, runsInPreviousDays, summarizeRuns } from '../utils/analytics.js';
import { formatNumber } from '../utils/format.js';

export default function DashboardPage() {
  // Real: saved projects from the API.
  const { projects, loading, error } = useProjects();

  // Real: test case review counts from the API.
  const [reviewCounts, setReviewCounts] = useState(null);
  useEffect(() => {
    let active = true;
    getTestCaseCounts()
      .then((counts) => active && setReviewCounts(counts))
      .catch(() => active && setReviewCounts(undefined));
    return () => {
      active = false;
    };
  }, []);
  const reviewValue = (key) => (reviewCounts === null ? '…' : reviewCounts === undefined ? '—' : formatNumber(reviewCounts[key]));
  const reviewHint = reviewCounts === undefined ? 'Could not load test cases' : undefined;

  // Demo: test execution statistics (real test runs arrive in a later phase).
  const stats = useMemo(() => {
    const all = summarizeRuns(demoTestRuns);
    const current = summarizeRuns(runsInLastDays(demoTestRuns, 30));
    const previous = summarizeRuns(runsInPreviousDays(demoTestRuns, 30));
    return {
      all,
      change: {
        runs: percentChange(current.runs, previous.runs),
        passed: percentChange(current.passed, previous.passed),
        failed: percentChange(current.failed, previous.failed),
      },
    };
  }, []);

  const demoBadge = <DemoBadge label="Demo" />;
  let projectCount = formatNumber(projects.length);
  if (loading && !projects.length) projectCount = '…';
  else if (error) projectCount = '—';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Welcome back! Here is an overview of your testing workspace."
        actions={
          <Button as={Link} to="/projects/new" icon={Plus}>
            New Project
          </Button>
        }
      />

      <DemoNotice>
        Projects and test case review counts are real. Test run statistics, the trends chart and recent activity are
        demo data until test execution is added in a later phase.
      </DemoNotice>

      <section aria-label="Summary statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Projects"
          value={projectCount}
          icon={FolderKanban}
          tone="primary"
          hint={error ? 'Could not load projects' : 'Saved projects'}
        />
        <StatCard
          label="Total Test Runs"
          value={formatNumber(stats.all.runs)}
          icon={PlayCircle}
          tone="violet"
          badge={demoBadge}
          change={stats.change.runs}
          changeLabel="vs previous 30 days"
        />
        <StatCard
          label="Passed Tests"
          value={formatNumber(stats.all.passed)}
          icon={CheckCircle2}
          tone="success"
          badge={demoBadge}
          change={stats.change.passed}
          changeLabel="vs previous 30 days"
        />
        <StatCard
          label="Failed Tests"
          value={formatNumber(stats.all.failed)}
          icon={XCircle}
          tone="danger"
          badge={demoBadge}
          change={stats.change.failed}
          changeLabel="vs previous 30 days"
          goodWhenUp={false}
        />
      </section>

      <section aria-labelledby="review-heading" className="space-y-3">
        <h2 id="review-heading" className="text-sm font-semibold text-slate-300">
          AI test case review
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Test Cases" value={reviewValue('total')} icon={ListChecks} tone="primary" hint={reviewHint || 'Generated with Gemini'} />
          <StatCard label="Pending Review" value={reviewValue('PENDING')} icon={Clock} tone="warning" hint={reviewHint || 'Waiting for a decision'} />
          <StatCard label="Approved" value={reviewValue('APPROVED')} icon={ThumbsUp} tone="success" hint={reviewHint || 'Ready for execution later'} />
          <StatCard label="Rejected" value={reviewValue('REJECTED')} icon={ThumbsDown} tone="danger" hint={reviewHint || 'Not kept'} />
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TestTrendsChart runs={demoTestRuns} />
        </div>
        <RecentActivity items={demoActivity} />
      </div>

      <RecentProjects projects={projects} loading={loading} error={error} />
    </div>
  );
}
