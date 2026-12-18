import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock, FileText, FolderGit2, GitBranch, Globe, Lock } from 'lucide-react';

import StatusBadge from '../ui/StatusBadge.jsx';
import Button from '../ui/Button.jsx';
import { MetaLine, urlHost } from './ProjectMeta.jsx';
import { formatRelativeTime } from '../../utils/format.js';

/**
 * Saved project summary (shape from GET /api/projects).
 * `layout="grid"` renders a card, `layout="list"` a compact row.
 */
export default function ProjectCard({ project, layout = 'grid' }) {
  const to = `/projects/${project.id}`;
  const repoName = `${project.owner}/${project.repositoryName}`;
  const RepoIcon = project.repositoryVisibility === 'private' ? Lock : FolderGit2;
  const updated = formatRelativeTime(new Date(project.updatedAt).getTime());
  const description = project.description || project.repository?.description || 'No description';
  const docs = `${project.documentationCount} ${project.documentationCount === 1 ? 'document' : 'documents'}`;

  if (layout === 'list') {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-navy-700/80 bg-navy-850/80 p-4 shadow-card transition-colors hover:border-navy-600 md:flex-row md:items-center md:gap-6">
        <div className="min-w-0 md:w-64 lg:w-80">
          <Link to={to} className="block truncate font-medium text-white hover:text-primary-300">
            {project.name}
          </Link>
          <p className="truncate text-xs text-slate-500">{description}</p>
        </div>
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
          <MetaLine icon={RepoIcon} title={project.githubUrl}>{repoName}</MetaLine>
          <MetaLine icon={Globe} title={project.applicationUrl}>{urlHost(project.applicationUrl)}</MetaLine>
          <MetaLine icon={Clock}>Updated {updated}</MetaLine>
        </div>
        <div className="flex items-center justify-between gap-3 md:justify-end">
          <StatusBadge status={`repo-${project.repositoryStatus}`} />
          <Button as={Link} to={to} variant="secondary" size="sm">
            View<span className="sr-only"> {project.name}</span>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <article className="group flex flex-col rounded-2xl border border-navy-700/80 bg-navy-850/80 p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-500/40 motion-reduce:hover:translate-y-0">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-500/10 text-primary-300 ring-1 ring-primary-400/20">
          <FolderGit2 size={20} aria-hidden="true" />
        </span>
        <StatusBadge status={`repo-${project.repositoryStatus}`} />
      </div>

      <h3 className="mt-4 truncate text-base font-semibold text-white" title={project.name}>
        <Link to={to} className="hover:text-primary-300">
          {project.name}
        </Link>
      </h3>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-400">{description}</p>

      <div className="mt-4 space-y-2">
        <MetaLine icon={RepoIcon} title={project.githubUrl}>
          {repoName}
          <span className="text-slate-500"> · {project.repositoryVisibility}</span>
        </MetaLine>
        <MetaLine icon={Globe} title={project.applicationUrl}>{urlHost(project.applicationUrl)}</MetaLine>
        <MetaLine icon={GitBranch}>{project.defaultBranch || 'Unknown branch'}</MetaLine>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-navy-700/70 pt-4">
        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-slate-500">
          <FileText size={13} className="shrink-0" aria-hidden="true" />
          {docs}
          {project.repository?.primaryLanguage && ` · ${project.repository.primaryLanguage}`}
          {` · ${updated}`}
        </span>
        <Link
          to={to}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-300 hover:text-primary-300/80"
        >
          View <ArrowUpRight size={15} aria-hidden="true" />
          <span className="sr-only">{project.name}</span>
        </Link>
      </div>
    </article>
  );
}
