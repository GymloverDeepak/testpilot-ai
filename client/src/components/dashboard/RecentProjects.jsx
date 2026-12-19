import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, FolderGit2, FolderPlus, Plus } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import DataTable from '../ui/DataTable.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import LoadingState from '../ui/LoadingState.jsx';
import { formatRelativeTime } from '../../utils/format.js';

/** The most recently updated saved projects (real data from the API). */
export default function RecentProjects({ projects, loading, error, lastRuns = {}, limit = 5 }) {
  const recent = useMemo(
    () => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit),
    [projects, limit]
  );

  const columns = [
    {
      key: 'name',
      header: 'Project',
      primary: true,
      render: (p) => (
        <Link to={`/projects/${p.id}`} className="font-medium text-white hover:text-primary-300">
          {p.name}
        </Link>
      ),
    },
    {
      key: 'repository',
      header: 'GitHub repository',
      render: (p) => (
        <span className="inline-flex items-center gap-1.5 text-slate-400">
          <FolderGit2 size={14} className="shrink-0 text-slate-500" aria-hidden="true" />
          {p.owner}/{p.repositoryName}
        </span>
      ),
    },
    {
      key: 'lastRun',
      header: 'Last test run',
      // lastRuns: { projectId: ISO time of the latest run } from GET /api/dashboard.
      render: (p) =>
        lastRuns[p.id] ? (
          <span className="whitespace-nowrap text-slate-300">{formatRelativeTime(new Date(lastRuns[p.id]).getTime())}</span>
        ) : (
          <span className="text-slate-500">Not run yet</span>
        ),
    },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={`repo-${p.repositoryStatus}`} /> },
    {
      key: 'updated',
      header: 'Updated',
      hideOnMobile: true,
      className: 'whitespace-nowrap',
      render: (p) => formatRelativeTime(new Date(p.updatedAt).getTime()),
    },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (p) => (
        <Button as={Link} to={`/projects/${p.id}`} variant="secondary" size="sm">
          View<span className="sr-only"> {p.name}</span>
        </Button>
      ),
    },
  ];

  let body;
  if (loading && !projects.length) body = <LoadingState label="Loading projects..." className="py-12" />;
  else if (error) body = <EmptyState icon={AlertCircle} title="Could not load projects" description={error} />;
  else
    body = (
      <DataTable
        columns={columns}
        data={recent}
        pageSize={limit}
        caption="Recent projects"
        emptyState={
          <EmptyState
            icon={FolderPlus}
            title="No projects yet"
            description="Connect a GitHub repository to create your first project."
            action={
              <Button as={Link} to="/projects/new" icon={Plus} size="sm">
                New Project
              </Button>
            }
          />
        }
      />
    );

  return (
    <Card>
      <CardHeader
        title="Recent Projects"
        description="Your saved projects, most recently updated first"
        actions={
          <Link to="/projects" className="inline-flex items-center gap-1 text-sm font-medium text-primary-300 hover:text-primary-300/80">
            View all <ArrowRight size={15} aria-hidden="true" />
          </Link>
        }
      />
      <div className="mt-4">{body}</div>
    </Card>
  );
}
