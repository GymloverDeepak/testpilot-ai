// Strict parsing of GitHub repository URLs. Only https://github.com/<owner>/<repo>
// is accepted, so user input can never choose the host the server talks to:
// the owner and repository names are only ever used as URL path segments for
// the configured GitHub API.
import ApiError from './ApiError.js';

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_HOSTS = new Set(['github.com', 'www.github.com']);

/**
 * Returns { owner, repo, url } for a valid repository URL; otherwise null.
 * `url` is the canonical form https://github.com/<owner>/<repo>.
 */
export function parseGitHubRepoUrl(raw) {
  if (typeof raw !== 'string') return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  // Exact host match blocks look-alikes such as github.com.evil.example or
  // https://github.com@evil.example (which parses with host evil.example).
  if (url.protocol !== 'https:' || !GITHUB_HOSTS.has(url.hostname.toLowerCase())) return null;
  if (url.username || url.password || (url.port && url.port !== '443')) return null;

  const segments = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (segments.length !== 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repo) || repo === '.' || repo === '..') return null;

  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

/** Like parseGitHubRepoUrl, but throws a 400 ApiError tied to `field`. */
export function parseGitHubRepoUrlOrThrow(raw, field = 'githubUrl') {
  const parsed = parseGitHubRepoUrl(raw);
  if (!parsed) {
    const message = 'Enter a GitHub repository URL like https://github.com/owner/repository.';
    throw new ApiError(400, message, { errors: [{ field, message }], code: 'INVALID_GITHUB_URL' });
  }
  return parsed;
}
