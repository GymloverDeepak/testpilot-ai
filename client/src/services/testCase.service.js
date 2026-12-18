// Test case generation (Gemini, via the backend) and review API calls.
import api from './api.js';

// The backend waits for Gemini (up to its own timeout, plus one repair attempt),
// so generation requests get a long client timeout.
const GENERATION_TIMEOUT_MS = 6 * 60 * 1000;

/** All test cases, optionally filtered: { projectId, category, priority, status, search, generationId }. */
export async function listTestCases(filters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value != null));
  const { data } = await api.get('/test-cases', { params });
  return { testCases: data.data, counts: data.counts };
}

export async function getTestCaseCounts() {
  const { data } = await api.get('/test-cases/counts');
  return data.data;
}

/** One test case with its review history. */
export async function getTestCase(id) {
  const { data } = await api.get(`/test-cases/${encodeURIComponent(id)}`);
  return data.data;
}

/** Edits a test case. It returns to PENDING review. `projectId` guards against cross-project edits. */
export async function updateTestCase(id, projectId, changes) {
  const { data } = await api.patch(`/test-cases/${encodeURIComponent(id)}`, { projectId, ...changes });
  return data.data;
}

export async function approveTestCase(id, projectId) {
  const { data } = await api.post(`/test-cases/${encodeURIComponent(id)}/approve`, { projectId });
  return data.data;
}

export async function rejectTestCase(id, projectId) {
  const { data } = await api.post(`/test-cases/${encodeURIComponent(id)}/reject`, { projectId });
  return data.data;
}

/** Prepares and summarizes the context Gemini would receive. Does not call Gemini. */
export async function analyzeProject(projectId) {
  const { data } = await api.post(`/projects/${encodeURIComponent(projectId)}/analyze`);
  return data.data;
}

/** Generates test cases with Gemini. Resolves with { generation, testCases }. */
export async function generateTestCases(projectId, { count, categories }) {
  const { data } = await api.post(
    `/projects/${encodeURIComponent(projectId)}/test-cases/generate`,
    { count, categories },
    { timeout: GENERATION_TIMEOUT_MS }
  );
  return data.data;
}

export async function listGenerations(projectId) {
  const { data } = await api.get(`/projects/${encodeURIComponent(projectId)}/test-generations`);
  return data.data;
}

/** Review counts for one project: { total, PENDING, APPROVED, REJECTED }. */
export async function getProjectTestCaseCounts(projectId) {
  const { data } = await api.get(`/projects/${encodeURIComponent(projectId)}/test-cases`);
  return data.counts;
}
