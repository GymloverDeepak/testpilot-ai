import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FolderPlus, FolderSearch, LayoutGrid, List, Plus, RefreshCw } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Button from '../components/ui/Button.jsx';
import SearchInput from '../components/ui/SearchInput.jsx';
import FilterSelect from '../components/ui/FilterSelect.jsx';
import SegmentedControl from '../components/ui/SegmentedControl.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import Card from '../components/ui/Card.jsx';
import { REPOSITORY_STATUS_OPTIONS } from '../components/ui/StatusBadge.jsx';
import ProjectCard from '../components/projects/ProjectCard.jsx';
import { useProjects } from '../hooks/useProjects.js';

const VIEW_OPTIONS = [
  { value: 'grid', label: 'Grid view', icon: LayoutGrid },
  { value: 'list', label: 'List view', icon: List },
];

export default function ProjectsPage() {
  const { projects, loading, error, reload } = useProjects();
  const { state: navState } = useLocation();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState('grid');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects
      .filter((p) => !status || p.repositoryStatus === status)
      .filter(
        (p) =>
          !q ||
          [p.name, `${p.owner}/${p.repositoryName}`, p.applicationUrl, p.description, p.repository?.description]
            .filter(Boolean)
            .some((field) => field.toLowerCase().includes(q))
      );
  }, [projects, query, status]);

  const hasFilters = Boolean(query || status);
  const clearFilters = () => {
    setQuery('');
    setStatus('');
  };

  let content;
  if (loading && !projects.length) {
    content = <LoadingState label="Loading projects..." />;
  } else if (error) {
    content = (
      <Card>
        <EmptyState
          icon={AlertCircle}
          title="Could not load projects"
          description={error}
          action={
            <Button variant="secondary" icon={RefreshCw} onClick={reload}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  } else if (projects.length === 0) {
    content = (
      <Card>
        <EmptyState
          icon={FolderPlus}
          title="No projects yet"
          description="Create a project by connecting a GitHub repository. It will be saved and listed here."
          action={
            <Button as={Link} to="/projects/new" icon={Plus}>
              New Project
            </Button>
          }
        />
      </Card>
    );
  } else if (filtered.length === 0) {
    content = (
      <Card>
        <EmptyState
          icon={FolderSearch}
          title="No matching projects"
          description="Try a different search term or status filter."
          action={
            <Button variant="secondary" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      </Card>
    );
  } else if (view === 'grid') {
    content = (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
    );
  } else {
    content = (
      <div className="space-y-3">
        {filtered.map((project) => (
          <ProjectCard key={project.id} project={project} layout="list" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Applications connected to TestPilot AI, saved with their verified GitHub repositories."
        actions={
          <Button as={Link} to="/projects/new" icon={Plus}>
            New Project
          </Button>
        }
      />

      {navState?.deletedProjectName && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-300" aria-hidden="true" />
          Project “{navState.deletedProjectName}” was deleted.
        </div>
      )}

      {projects.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Search projects..." className="sm:max-w-xs sm:flex-1" />
          <FilterSelect
            value={status}
            onChange={setStatus}
            options={REPOSITORY_STATUS_OPTIONS}
            allLabel="All statuses"
            label="Filter by repository status"
            className="sm:w-52"
          />
          <div className="flex items-center justify-between gap-3 sm:ml-auto">
            <span className="text-sm text-slate-400" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'project' : 'projects'}
            </span>
            <SegmentedControl label="Layout" value={view} onChange={setView} options={VIEW_OPTIONS} iconOnly />
          </div>
        </div>
      )}

      {content}
    </div>
  );
}
