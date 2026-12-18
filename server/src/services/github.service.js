// GitHub REST API client (read-only). Every request goes through safeRequest,
// pinned to the configured API host, with timeouts and response size limits.
// The token (if any) is sent only to that host and is never logged or returned.
import { z } from 'zod';
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { safeRequest, SafeHttpError } from '../utils/safeHttp.js';

const API_HOST = new URL(env.githubApiBaseUrl).host.toLowerCase();
const DEFAULT_TIMEOUT_MS = 15000;

function buildHeaders() {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'TestPilot-AI',
    ...(env.githubToken && { Authorization: `Bearer ${env.githubToken}` }),
  };
}

/** Builds an API URL from fixed path segments; each segment is URL-encoded. */
const apiUrl = (segments, query = '') =>
  `${env.githubApiBaseUrl}/${segments.map((s) => encodeURIComponent(s)).join('/')}${query}`;

function rateLimitError(headers) {
  const reset = Number(headers['x-ratelimit-reset']);
  const minutes = reset ? Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000)) : null;
  const wait = minutes ? ` Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.` : ' Try again later.';
  const hint = env.githubToken ? '' : ' Adding a GITHUB_TOKEN to server/.env raises the limit.';
  return new ApiError(429, `GitHub API rate limit reached.${wait}${hint}`, { code: 'GITHUB_RATE_LIMITED' });
}

/**
 * GETs a GitHub API resource and returns { status, data } for 2xx responses.
 * Maps transport and HTTP errors to safe ApiErrors. 404/409 are returned to the
 * caller via `allowStatuses` when they carry meaning (e.g. empty repository).
 */
async function githubGet(segments, { query = '', maxBytes = 2 * 1024 * 1024, allowStatuses = [] } = {}) {
  let response;
  try {
    response = await safeRequest(apiUrl(segments, query), {
      headers: buildHeaders(),
      allowedHosts: [API_HOST],
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxBytes,
    });
  } catch (err) {
    if (err instanceof SafeHttpError) {
      if (err.code === 'TIMEOUT') throw new ApiError(504, 'GitHub did not respond in time. Try again.', { code: 'GITHUB_TIMEOUT' });
      if (err.code === 'TOO_LARGE') throw new ApiError(502, 'GitHub returned more data than allowed.', { code: 'GITHUB_RESPONSE_TOO_LARGE' });
      if (err.code === 'BLOCKED_DESTINATION') throw new ApiError(502, 'The configured GitHub API address is not allowed.', { code: 'GITHUB_BLOCKED' });
    }
    throw new ApiError(502, 'Could not reach GitHub. Check the server’s internet connection and try again.', { code: 'GITHUB_UNREACHABLE' });
  }

  const { status, headers } = response;
  let data = null;
  try {
    data = response.body.length ? JSON.parse(response.body.toString('utf8')) : null;
  } catch {
    if (status >= 200 && status < 300) throw new ApiError(502, 'GitHub returned an invalid response.', { code: 'GITHUB_INVALID_RESPONSE' });
  }

  if (status >= 200 && status < 300) return { status, data };
  if (allowStatuses.includes(status)) return { status, data };

  if ((status === 403 || status === 429) && (headers['x-ratelimit-remaining'] === '0' || headers['retry-after'])) {
    throw rateLimitError(headers);
  }
  if (status === 401) {
    throw new ApiError(502, 'GitHub rejected the configured token. Check GITHUB_TOKEN in server/.env.', { code: 'GITHUB_BAD_TOKEN' });
  }
  if (status === 403) throw new ApiError(403, 'GitHub denied access to this repository.', { code: 'GITHUB_FORBIDDEN' });
  if (status === 404) throw new ApiError(404, 'Not found on GitHub.', { code: 'GITHUB_NOT_FOUND' });
  if (status === 451) throw new ApiError(451, 'This repository is unavailable for legal reasons.', { code: 'GITHUB_UNAVAILABLE_LEGAL' });
  if (status >= 500) throw new ApiError(502, 'GitHub is temporarily unavailable. Try again shortly.', { code: 'GITHUB_UNAVAILABLE' });
  throw new ApiError(502, `GitHub returned an unexpected response (HTTP ${status}).`, { code: 'GITHUB_UNEXPECTED_STATUS' });
}

/* ----------------------------- Response schemas ----------------------------- */

const repositorySchema = z.object({
  name: z.string(),
  full_name: z.string(),
  owner: z.object({ login: z.string() }),
  private: z.boolean(),
  visibility: z.enum(['public', 'private', 'internal']).optional(),
  html_url: z.url(),
  description: z.string().nullable(),
  default_branch: z.string().min(1),
  language: z.string().nullable(),
  stargazers_count: z.number().int(),
  forks_count: z.number().int(),
  open_issues_count: z.number().int(),
  size: z.number().int(),
  archived: z.boolean(),
  pushed_at: z.string().nullable(),
});

const contentsSchema = z.array(
  z.object({ name: z.string(), path: z.string(), type: z.enum(['file', 'dir', 'symlink', 'submodule']), size: z.number().int() })
);

const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.enum(['blob', 'tree', 'commit']), size: z.number().int().optional() })),
});

const languagesSchema = z.record(z.string(), z.number());

function parseOrThrow(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiError(502, 'GitHub returned an unexpected response format.', { code: 'GITHUB_INVALID_RESPONSE' });
  return result.data;
}

/* --------------------------------- Public API -------------------------------- */

/**
 * Repository metadata. A missing or inaccessible repository is reported as a
 * 404 field error on `field`, so forms can show it next to the URL input.
 */
export async function getRepository(owner, repo, { field = 'githubUrl' } = {}) {
  try {
    const { data } = await githubGet(['repos', owner, repo]);
    const r = parseOrThrow(repositorySchema, data);
    return {
      owner: r.owner.login,
      name: r.name,
      fullName: r.full_name,
      htmlUrl: r.html_url,
      description: r.description,
      defaultBranch: r.default_branch,
      visibility: r.visibility || (r.private ? 'private' : 'public'),
      primaryLanguage: r.language,
      stars: r.stargazers_count,
      forks: r.forks_count,
      openIssues: r.open_issues_count,
      sizeKb: r.size,
      archived: r.archived,
      pushedAt: r.pushed_at,
    };
  } catch (err) {
    if (err.code === 'GITHUB_NOT_FOUND' || err.code === 'GITHUB_FORBIDDEN') {
      const message = env.githubToken
        ? 'Repository not found, or the configured GitHub token cannot access it.'
        : 'Repository not found. If it is private, add a GITHUB_TOKEN with access to server/.env.';
      throw new ApiError(404, message, { code: 'GITHUB_REPO_NOT_FOUND', errors: [{ field, message }] });
    }
    throw err;
  }
}

/** Root directory listing (default branch). Returns null for an empty repository. */
export async function getRootContents(owner, repo) {
  const { status, data } = await githubGet(['repos', owner, repo, 'contents'], { allowStatuses: [404] });
  if (status === 404) return null; // GitHub answers 404 "This repository is empty."
  return parseOrThrow(contentsSchema, data);
}

/**
 * Full file tree of the default branch in one request (GitHub caps it at
 * 100,000 entries / 7 MB and sets `truncated`). Returns null when empty.
 */
export async function getTree(owner, repo, branch) {
  const { status, data } = await githubGet(['repos', owner, repo, 'git', 'trees', branch], {
    query: '?recursive=1',
    maxBytes: 12 * 1024 * 1024,
    allowStatuses: [409],
  });
  if (status === 409) return null; // 409 "Git Repository is empty."
  return parseOrThrow(treeSchema, data);
}

/** Bytes of code per language, e.g. { JavaScript: 12345 }. */
export async function getLanguages(owner, repo) {
  const { data } = await githubGet(['repos', owner, repo, 'languages']);
  return parseOrThrow(languagesSchema, data);
}

/** Whether a token is configured, plus the current core rate limit (does not use quota). */
export async function getConnectionStatus() {
  const { data } = await githubGet(['rate_limit']);
  const core = data?.resources?.core || {};
  return {
    tokenConfigured: Boolean(env.githubToken),
    apiHost: API_HOST,
    rateLimit: {
      limit: core.limit ?? null,
      remaining: core.remaining ?? null,
      resetAt: core.reset ? new Date(core.reset * 1000).toISOString() : null,
    },
  };
}
