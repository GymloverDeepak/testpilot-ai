// Project business logic: validation of URLs, GitHub verification and storage.
import ApiError from '../utils/ApiError.js';
import { parseGitHubRepoUrl } from '../utils/githubUrl.js';
import { assertSafeApplicationUrl } from '../utils/networkSafety.js';
import * as projects from '../db/projectRepository.js';
import { isUniqueViolation } from '../db/database.js';
import { analyzeRepository } from './repositoryAnalysis.service.js';
import { getRepository } from './github.service.js';
import { deleteProjectFiles } from './document.service.js';
import { deleteProjectScreenshots } from './testRun.service.js';

function duplicateError(existing) {
  const message = `This repository is already added as project "${existing.name}".`;
  return new ApiError(409, message, {
    code: 'DUPLICATE_PROJECT',
    errors: [{ field: 'githubUrl', message, projectId: existing.id }],
  });
}

/**
 * Creates a project after verifying the repository on GitHub.
 * The application URL is validated (scheme, host, DNS -> public IPs) but never visited.
 * @param {{name: string, githubUrl: string, applicationUrl: string, description?: string|null}} input
 */
export async function createProject(input) {
  // 1. Check both URLs and report every field problem at once.
  const fieldErrors = [];
  const repoRef = parseGitHubRepoUrl(input.githubUrl);
  if (!repoRef) {
    fieldErrors.push({ field: 'githubUrl', message: 'Enter a GitHub repository URL like https://github.com/owner/repository.' });
  }
  let applicationUrl;
  try {
    applicationUrl = await assertSafeApplicationUrl(input.applicationUrl);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    fieldErrors.push(...err.errors);
  }
  if (fieldErrors.length) {
    throw new ApiError(400, fieldErrors[0].message, { code: 'VALIDATION_FAILED', errors: fieldErrors });
  }

  // 2. Cheap duplicate check before calling GitHub.
  const existing = await projects.findProjectByRepository(repoRef.owner, repoRef.repo);
  if (existing) throw duplicateError(existing);

  // 3. Verify on GitHub and collect structure (throws for missing/private repos).
  const { metadata, analysis } = await analyzeRepository(repoRef.owner, repoRef.repo);

  // GitHub follows renames, so check again with the canonical names.
  const canonicalExisting = await projects.findProjectByRepository(metadata.owner, metadata.name);
  if (canonicalExisting) throw duplicateError(canonicalExisting);

  let id;
  try {
    id = await projects.insertProject(
      {
        name: input.name,
        githubUrl: `https://github.com/${metadata.owner}/${metadata.name}`,
        owner: metadata.owner,
        repositoryName: metadata.name,
        applicationUrl,
        description: input.description || null,
        defaultBranch: metadata.defaultBranch,
        repositoryVisibility: metadata.visibility,
        repositoryStatus: ['completed', 'empty'].includes(analysis.status) ? 'connected' : 'partial',
      },
      analysis
    );
  } catch (err) {
    // A concurrent request may have inserted the same repository.
    if (isUniqueViolation(err)) {
      throw duplicateError((await projects.findProjectByRepository(metadata.owner, metadata.name)) || { id: null, name: 'another project' });
    }
    throw err;
  }

  return projects.findProjectById(id);
}

export function listProjects() {
  return projects.findAllProjects();
}

export async function getProject(id) {
  const project = await projects.findProjectById(id);
  if (!project) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  return project;
}

/** Deletes the project, its database rows (cascade) and, locally, its uploaded files and screenshots. */
export async function deleteProject(id) {
  if (!(await projects.deleteProjectById(id))) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  await deleteProjectFiles(id);
  await deleteProjectScreenshots(id);
  return { id };
}

/** Checks a repository URL without saving anything (used for form feedback). */
export async function verifyRepository(githubUrl) {
  const repoRef = parseGitHubRepoUrl(githubUrl);
  if (!repoRef) {
    const message = 'Enter a GitHub repository URL like https://github.com/owner/repository.';
    throw new ApiError(400, message, { code: 'INVALID_GITHUB_URL', errors: [{ field: 'githubUrl', message }] });
  }
  const metadata = await getRepository(repoRef.owner, repoRef.repo);
  const existing = await projects.findProjectByRepository(metadata.owner, metadata.name);
  return {
    owner: metadata.owner,
    name: metadata.name,
    fullName: metadata.fullName,
    htmlUrl: metadata.htmlUrl,
    description: metadata.description,
    defaultBranch: metadata.defaultBranch,
    visibility: metadata.visibility,
    primaryLanguage: metadata.primaryLanguage,
    archived: metadata.archived,
    existingProject: existing ? { id: existing.id, name: existing.name } : null,
  };
}
