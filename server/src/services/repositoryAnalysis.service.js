// Collects repository metadata and file structure from GitHub.
// Read-only: no repository code is downloaded, installed, built or executed,
// and only names, types and sizes of files are stored.
import * as github from './github.service.js';

export const MAX_ROOT_ENTRIES = 200;
export const MAX_SOURCE_FILES = 500;

// Folders that never contain the application's own source.
const IGNORED_DIRECTORIES = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'vendor', '.next', '.nuxt', '.svelte-kit',
  '.cache', '.turbo', 'target', 'bin', 'obj', '__pycache__', '.venv', 'venv', 'env', '.idea', '.vscode',
  'bower_components', '.gradle', '.terraform',
]);

const SOURCE_EXTENSIONS = new Set([
  'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'vue', 'svelte', 'astro', 'html', 'htm', 'css', 'scss', 'sass', 'less',
  'py', 'java', 'kt', 'go', 'rb', 'php', 'cs', 'swift', 'dart', 'rs', 'graphql', 'gql',
]);

// Config and manifest files that describe how the app is built and routed.
const KEY_FILES = /^(package\.json|requirements\.txt|pyproject\.toml|pom\.xml|build\.gradle(\.kts)?|gemfile|composer\.json|go\.mod|cargo\.toml|dockerfile|docker-compose\.ya?ml|readme\.md|(vite|next|nuxt|svelte|astro|angular|webpack|playwright|cypress|jest|vitest)\.config\.[a-z]+|angular\.json|tsconfig\.json|\.env\.example)$/i;

/** True when a tree path is a relevant source or key project file. */
export function isRelevantSourcePath(path) {
  const parts = path.split('/');
  if (parts.slice(0, -1).some((dir) => IGNORED_DIRECTORIES.has(dir.toLowerCase()))) return false;
  const fileName = parts[parts.length - 1];
  if (/\.min\.(js|css)$/i.test(fileName)) return false;
  if (KEY_FILES.test(fileName)) return true;
  const extension = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
  return SOURCE_EXTENSIONS.has(extension);
}

/** Reduces a GitHub tree to counts and a capped, sorted list of relevant files. */
export function summarizeTree(tree) {
  let totalFiles = 0;
  let totalDirectories = 0;
  const relevant = [];
  for (const entry of tree.tree) {
    if (entry.type === 'tree') totalDirectories++;
    else if (entry.type === 'blob') {
      totalFiles++;
      if (isRelevantSourcePath(entry.path)) relevant.push({ path: entry.path, size: entry.size ?? 0 });
    }
  }
  relevant.sort((a, b) => a.path.localeCompare(b.path));
  return {
    totalFiles,
    totalDirectories,
    sourceFiles: relevant.slice(0, MAX_SOURCE_FILES),
    sourceFilesTotal: relevant.length,
    truncated: tree.truncated || relevant.length > MAX_SOURCE_FILES,
  };
}

/**
 * Fetches metadata (required: errors propagate, so invalid repositories are
 * rejected) and then structure (best effort: failures give a 'partial' result).
 * Returns { metadata, analysis } where analysis.status is
 * 'completed' | 'partial' | 'empty' | 'failed'.
 */
export async function analyzeRepository(owner, repo) {
  const metadata = await github.getRepository(owner, repo);

  const [contentsResult, treeResult, languagesResult] = await Promise.allSettled([
    github.getRootContents(metadata.owner, metadata.name),
    github.getTree(metadata.owner, metadata.name, metadata.defaultBranch),
    github.getLanguages(metadata.owner, metadata.name),
  ]);

  const errors = [contentsResult, treeResult]
    .filter((r) => r.status === 'rejected')
    .map((r) => r.reason?.message || 'Unknown error');

  const contents = contentsResult.status === 'fulfilled' ? contentsResult.value : undefined;
  const tree = treeResult.status === 'fulfilled' ? treeResult.value : undefined;
  const isEmpty = contents === null || tree === null;

  const rootEntries = (contents || [])
    .map(({ name, type, size }) => ({ name, type, size }))
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    .slice(0, MAX_ROOT_ENTRIES);

  const treeSummary = tree ? summarizeTree(tree) : null;

  let status;
  if (isEmpty) status = 'empty';
  else if (errors.length === 2) status = 'failed';
  else if (errors.length || treeSummary?.truncated || (contents && contents.length > MAX_ROOT_ENTRIES)) status = 'partial';
  else status = 'completed';

  return {
    metadata,
    analysis: {
      status,
      htmlUrl: metadata.htmlUrl,
      description: metadata.description,
      primaryLanguage: metadata.primaryLanguage,
      languages: languagesResult.status === 'fulfilled' ? languagesResult.value : {},
      stars: metadata.stars,
      forks: metadata.forks,
      openIssues: metadata.openIssues,
      sizeKb: metadata.sizeKb,
      archived: metadata.archived,
      pushedAt: metadata.pushedAt,
      rootEntries,
      sourceFiles: treeSummary?.sourceFiles || [],
      totalFiles: treeSummary?.totalFiles ?? null,
      totalDirectories: treeSummary?.totalDirectories ?? null,
      treeTruncated: Boolean(treeSummary?.truncated),
      errorMessage: errors.length ? errors.join(' ') : null,
    },
  };
}
