// Test execution API calls (Phase 5).
import api from './api.js';

const id = (value) => encodeURIComponent(value);

export async function getExecutionStatus() {
  const { data } = await api.get('/execution/status');
  return data.data;
}

/** Which approved test cases would run and which are blocked (runs nothing). */
export async function getExecutionPlan(projectId) {
  const { data } = await api.get(`/projects/${id(projectId)}/test-runs/plan`);
  return data.data;
}

/** Read-only: which of the project's test cases (any status) the automation supports. */
export async function getExecutionCompatibility(projectId) {
  const { data } = await api.get(`/projects/${id(projectId)}/test-runs/compatibility`);
  return data.data;
}

/**
 * Starts a run of the project's approved test cases (or only `testCaseIds`, which must be approved).
 * Returns the new run (status "running").
 * includeNotApproved also records the other test cases in the run (never executed) so its report covers all of them.
 */
export async function startTestRun(projectId, { testCaseIds, includeNotApproved = false } = {}) {
  const body = {};
  if (testCaseIds?.length) body.testCaseIds = testCaseIds.map(Number);
  if (includeNotApproved) body.includeNotApproved = true;
  const { data } = await api.post(`/projects/${id(projectId)}/test-runs`, body);
  return data.data;
}

/** Latest execution result of each test case (optionally of one project). */
export async function getLatestResults(projectId) {
  const { data } = await api.get('/test-results/latest', { params: projectId ? { projectId } : {} });
  return data.data;
}

/** Download URL of a run's report: format is pdf, xlsx or csv. */
export const reportUrl = (runId, format) => `${api.defaults.baseURL}/test-runs/${id(runId)}/report?format=${encodeURIComponent(format)}`;

export async function listTestRuns(projectId) {
  const { data } = await api.get('/test-runs', { params: projectId ? { projectId } : {} });
  return data.data;
}

/** A run with its results. */
export async function getTestRun(runId) {
  const { data } = await api.get(`/test-runs/${id(runId)}`);
  return data.data;
}

export async function cancelTestRun(runId) {
  const { data } = await api.post(`/test-runs/${id(runId)}/cancel`, {});
  return data.data;
}

/** One result with logs and the linked test case. */
export async function getTestResult(resultId) {
  const { data } = await api.get(`/test-results/${id(resultId)}`);
  return data.data;
}

/** URL of a result's failure screenshot (served by the backend). */
export const screenshotUrl = (resultId) => `${api.defaults.baseURL}/test-results/${id(resultId)}/screenshot`;
