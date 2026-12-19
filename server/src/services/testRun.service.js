// Test execution (Phase 5): execution plans, starting/cancelling runs, results and
// screenshots. Only APPROVED test cases are ever executed. Pending and rejected
// test cases are never included in a run.
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { findProjectById } from '../db/projectRepository.js';
import * as testCaseRepository from '../db/testCaseRepository.js';
import * as runs from '../db/testRunRepository.js';
import { isUniqueViolation } from '../db/database.js';
import { deleteProjectScreenshotFiles } from '../db/screenshotStore.js';
import { findAdapter, supportedTargets } from '../execution/adapters/index.js';
import { planTestCase, planTestCases } from '../execution/planner.js';
import { executeRun, probeChromium } from '../execution/runner.js';
import { assertSafeApplicationUrl } from '../utils/networkSafety.js';

// One run at a time on this server (enforced through the database status): a run drives a real browser against an external
// site, so parallel runs would compete for resources and interfere with each other.
let activeRun = null; // { runId, promise }: the run executing in this process (used by tests to wait)
let starting = false; // a start request is between its checks and creating the run

async function requireProject(projectId) {
  const project = await findProjectById(projectId);
  if (!project) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  return project;
}

function requireAdapter(project) {
  const adapter = findAdapter(project.applicationUrl);
  if (!adapter) {
    const names = supportedTargets().map((t) => t.name).join(', ');
    throw new ApiError(422, `Automated execution is not available for ${project.applicationUrl}. Supported applications: ${names}.`, {
      code: 'TARGET_NOT_SUPPORTED',
    });
  }
  return adapter;
}

const settingsSnapshot = () => ({ ...env.execution });

// Chromium check result, reused for CHROMIUM_CHECK_TTL_MS so status requests do not
// start a browser each time (memory is tight on small hosting plans).
const CHROMIUM_CHECK_TTL_MS = 10 * 60 * 1000;
let chromiumCheck = null; // { result, at }
let chromiumCheckPending = null;

async function chromiumStatus(runInProgress) {
  if (chromiumCheck && Date.now() - chromiumCheck.at < CHROMIUM_CHECK_TTL_MS) {
    return { ...chromiumCheck.result, checkedAt: new Date(chromiumCheck.at).toISOString(), cached: true };
  }
  // A run already has a browser open: do not start a second one just for a status check.
  if (runInProgress) {
    return { installed: null, launched: null, version: null, error: null, checkedAt: null, cached: false, skipped: 'A test run is in progress.' };
  }
  if (!chromiumCheckPending) {
    chromiumCheckPending = probeChromium()
      .then((result) => {
        chromiumCheck = { result, at: Date.now() };
        return chromiumCheck;
      })
      .finally(() => {
        chromiumCheckPending = null;
      });
  }
  const { result, at } = await chromiumCheckPending;
  return { ...result, checkedAt: new Date(at).toISOString(), cached: false };
}

/** Tests only: forget the cached Chromium check. */
export function resetChromiumCheckForTests() {
  chromiumCheck = null;
}

/** Public execution settings (no secrets) and a read-only Chromium check. */
export async function getExecutionStatus() {
  const runInProgress = await runs.hasRunningRun();
  return {
    browser: 'chromium',
    headless: env.execution.headless,
    actionTimeoutMs: env.execution.actionTimeoutMs,
    navigationTimeoutMs: env.execution.navigationTimeoutMs,
    testTimeoutMs: env.execution.testTimeoutMs,
    supportedTargets: supportedTargets(),
    runInProgress,
    chromium: await chromiumStatus(runInProgress),
  };
}

const describePlan = ({ testCase, plan }) => ({
  testCaseId: testCase.id,
  title: testCase.title,
  module: testCase.module,
  action: plan.action,
  scenarioId: plan.scenario?.id ?? null,
  scenarioTitle: plan.scenario?.title ?? null,
  verifies: plan.scenario?.verifies ?? null,
  reason: plan.reason ?? null,
});

/** What would happen if the project's approved test cases were run now. Runs nothing. */
export async function getExecutionPlan(projectId) {
  const project = await requireProject(projectId);
  const counts = await testCaseRepository.countTestCasesByStatus(projectId);
  const adapter = findAdapter(project.applicationUrl);
  const approved = await testCaseRepository.findTestCases({ projectId, status: 'APPROVED' });
  const items = adapter ? planTestCases(adapter, approved).map(describePlan) : [];
  return {
    project: { id: project.id, name: project.name, applicationUrl: project.applicationUrl },
    target: adapter
      ? { supported: true, id: adapter.id, name: adapter.name, description: adapter.description || null, generic: Boolean(adapter.publicWebTarget), features: adapter.features }
      : { supported: false, message: `Automated execution is not available for ${project.applicationUrl}.`, supportedTargets: supportedTargets() },
    counts: {
      approved: counts.APPROVED,
      pending: counts.PENDING,
      rejected: counts.REJECTED,
      executable: items.filter((i) => i.action === 'run').length,
      blocked: items.filter((i) => i.action === 'block').length,
    },
    items,
    runInProgress: await runs.hasRunningRun(),
  };
}

const STATUS_WORD = { PENDING: 'pending review', REJECTED: 'rejected', APPROVED: 'approved' };

/**
 * The project's test cases that are not approved (and not already selected), recorded in a
 * run without being executed: BLOCKED with the planner's reason when the target does not
 * support them, otherwise SKIPPED because they are not approved. Never queued for the browser.
 */
async function planNotApproved(adapter, projectId, selected) {
  const taken = new Set(selected.map((tc) => tc.id));
  return (await testCaseRepository.findTestCases({ projectId }))
    .filter((tc) => !taken.has(tc.id) && tc.reviewStatus !== 'APPROVED')
    .map((testCase) => {
      const plan = planTestCase(adapter, testCase);
      const status = STATUS_WORD[testCase.reviewStatus] || testCase.reviewStatus.toLowerCase();
      return plan.action === 'block'
        ? { testCase, plan: { action: 'block', reason: `${plan.reason} Not executed (review status: ${status}).` } }
        : { testCase, plan: { action: 'skip', reason: `Not executed: the test case is ${status}; only approved test cases run.` } };
    });
}

/**
 * Read-only: whether each test case of the project (any review status) could be
 * automated against the project's target. Helps reviewers decide what to approve.
 * Changes nothing and runs nothing.
 */
export async function getCompatibility(projectId) {
  const project = await requireProject(projectId);
  const adapter = findAdapter(project.applicationUrl);
  const all = (await testCaseRepository.findTestCases({ projectId })).sort((a, b) => a.id - b.id);
  const items = adapter
    ? planTestCases(adapter, all).map((p) => ({ ...describePlan(p), reviewStatus: p.testCase.reviewStatus }))
    : [];
  return {
    project: { id: project.id, name: project.name, applicationUrl: project.applicationUrl },
    target: adapter ? { supported: true, id: adapter.id, name: adapter.name } : { supported: false },
    counts: { total: all.length, executable: items.filter((i) => i.action === 'run').length, blocked: items.filter((i) => i.action === 'block').length },
    items,
  };
}

/**
 * Starts a run of the project's APPROVED test cases (or the given subset, which
 * must all be approved test cases of this project). Returns immediately; the run
 * continues in the background and its progress is read with getRun().
 */
export async function startRun(projectId, { testCaseIds, includeNotApproved = false } = {}) {
  const project = await requireProject(projectId);
  const adapter = requireAdapter(project);
  // Generic targets can be any site: re-check right before the browser starts that the URL
  // is still public (including DNS), as at project creation. Done before the run lock below.
  if (adapter.publicWebTarget) {
    try {
      await assertSafeApplicationUrl(project.applicationUrl);
    } catch (error) {
      throw new ApiError(422, `The application URL cannot be tested: ${error.message}`, { code: 'TARGET_NOT_REACHABLE' });
    }
  }

  const runInProgress = () =>
    new ApiError(409, 'A test run is already in progress. Wait for it to finish or cancel it.', { code: 'RUN_IN_PROGRESS' });
  // One run at a time: an in-process flag covers concurrent requests to this server, and a
  // unique index (idx_test_runs_single_running) guarantees it in the database.
  if (starting) throw runInProgress();
  starting = true;
  try {
    return await createAndStartRun(project, adapter, { testCaseIds, includeNotApproved, runInProgress });
  } finally {
    starting = false;
  }
}

async function createAndStartRun(project, adapter, { testCaseIds, includeNotApproved, runInProgress }) {
  const projectId = project.id;
  if (await runs.hasRunningRun()) throw runInProgress();

  let selected;
  if (testCaseIds?.length) {
    const wanted = [...new Set(testCaseIds)];
    const found = await Promise.all(wanted.map((id) => testCaseRepository.findTestCase(id)));
    const problems = [];
    found.forEach((tc, i) => {
      if (!tc || tc.projectId !== project.id) problems.push({ field: 'testCaseIds', testCaseId: wanted[i], message: 'Test case not found in this project.' });
      else if (tc.reviewStatus !== 'APPROVED') {
        problems.push({ field: 'testCaseIds', testCaseId: tc.id, message: `TC-${tc.id} is ${tc.reviewStatus.toLowerCase()}; only approved test cases can run.` });
      }
    });
    if (problems.length) {
      throw new ApiError(400, problems.length === 1 ? problems[0].message : 'Some test cases cannot run.', { code: 'TEST_CASES_NOT_RUNNABLE', errors: problems });
    }
    selected = found;
  } else {
    selected = (await testCaseRepository.findTestCases({ projectId, status: 'APPROVED' })).sort((a, b) => a.id - b.id);
  }
  if (!selected.length) {
    throw new ApiError(400, 'This project has no approved test cases. Review and approve test cases before running them.', {
      code: 'NO_APPROVED_TEST_CASES',
    });
  }

  let items = planTestCases(adapter, selected);
  if (includeNotApproved) items = [...items, ...(await planNotApproved(adapter, projectId, selected))].sort((a, b) => a.testCase.id - b.testCase.id);
  const settings = settingsSnapshot();
  let runId;
  try {
    runId = await runs.createRun({
      projectId: project.id,
      browser: adapter.browser,
      targetUrl: project.applicationUrl,
      adapterId: adapter.id,
      settings,
      items,
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw runInProgress();
    throw err;
  }
  const scenarios = new Map(adapter.scenarios.map((s) => [s.id, s]));

  const promise = executeRun(runId, { adapter, scenarios, settings })
    .catch((error) => console.error(`[execution] run ${runId} crashed:`, error?.message || error))
    .finally(() => {
      if (activeRun?.runId === runId) activeRun = null;
    });
  activeRun = { runId, promise };
  return runs.findRun(runId);
}

async function requireRun(runId) {
  const run = await runs.findRun(runId);
  if (!run) throw new ApiError(404, 'Test run not found.', { code: 'RUN_NOT_FOUND' });
  return run;
}

export async function getRun(runId) {
  const run = await requireRun(runId);
  return { ...run, results: await runs.findResults(runId) };
}

/** Latest execution result per test case (optionally of one project). */
export async function latestResults({ projectId } = {}) {
  if (projectId) await requireProject(projectId);
  return runs.findLatestResults({ projectId });
}

export const listRuns = async ({ projectId } = {}) => {
  if (projectId) await requireProject(projectId);
  return runs.findRuns({ projectId });
};

export async function cancelRun(runId) {
  const run = await requireRun(runId);
  if (run.status !== 'running') throw new ApiError(409, 'This run has already finished.', { code: 'RUN_FINISHED' });
  await runs.requestCancel(runId);
  return runs.findRun(runId);
}

export async function getResult(resultId) {
  const result = await runs.findResult(resultId);
  if (!result) throw new ApiError(404, 'Test result not found.', { code: 'RESULT_NOT_FOUND' });
  const { screenshotFile, ...publicResult } = result;
  const testCase = await testCaseRepository.findTestCase(result.testCaseId);
  return { ...publicResult, testCase };
}

/**
 * A result's failure screenshot ({ contentType, data }): a validated file inside the screenshots
 * folder locally, or the stored image in PostgreSQL. No other file can ever be served.
 */
export async function getScreenshot(resultId) {
  const result = await runs.findResult(resultId);
  if (!result) throw new ApiError(404, 'Test result not found.', { code: 'RESULT_NOT_FOUND' });
  if (!result.screenshotFile) throw new ApiError(404, 'This result has no screenshot.', { code: 'SCREENSHOT_NOT_FOUND' });
  const image = await runs.findScreenshot(resultId);
  if (!image) throw new ApiError(404, 'The screenshot file is missing.', { code: 'SCREENSHOT_NOT_FOUND' });
  return image;
}

/** Removes a project's screenshot files locally (called after the project row is deleted). */
export const deleteProjectScreenshots = (projectId) => deleteProjectScreenshotFiles(projectId);

/** Tests only: resolves when the active run (if any) has finished. */
export const waitForActiveRun = () => activeRun?.promise ?? Promise.resolve();
