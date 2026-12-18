// GitHub-related API calls. The browser never talks to GitHub directly and
// never sees the token: the backend does the lookups.
import api from './api.js';

/** Looks up a repository without saving anything. */
export async function verifyRepository(url) {
  const { data } = await api.post('/github/verify', { url }, { timeout: 30000 });
  return data.data;
}

/** { tokenConfigured, apiHost, rateLimit: { limit, remaining, resetAt } } */
export async function getGitHubStatus() {
  const { data } = await api.get('/github/status', { timeout: 20000 });
  return data.data;
}
