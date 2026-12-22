// Test execution (Phase 5): execution plans, starting/cancelling runs, results and
// screenshots. Only APPROVED test cases are ever executed. Pending and rejected
// test cases are never included in a run.
import fs from 'node:fs';
import path from 'node:path';

import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { findProjectById } from '../db/projectRepository.js';
import * as testCaseRepository from '../db/testCaseRepository.js';
import * as runs from '../db/testRunRepository.js';
import { findAdapter, supportedTargets } from '../execution/adapters/index.js';
import { planTestCase, planTestCases } from '../execution/planner.js';
import { executeRun } from '../execution/runner.js';
import { assertSafeApplicationUrl } from '../utils/networkSafety.js';
import { isAuthenticationEnabled, loadRunAuthentication } from './projectAuth.service.js';

/**
 * Planner options for a project: "With Authentication" applies when the project has login
 * settings and the adapter does not sign in by itself (e.g. SauceDemo uses its demo accounts).
 */
const authOptions = (project, adapter) => ({ authenticated: Boolean(adapter && !adapter.ownsSignIn && isAuthenticationEnabled(project.id)) });

/** Public authentication info for plans (no credentials). */
function authenticationInfo(project, adapter) {
  if (!isAuthenticationEnabled(project.id)) return { enabled: false };
  if (adapter?.ownsSignIn) return { enabled: true, applied: false, note: `${adapter.name} signs in with its own demo accounts; the saved login settings are not used.` };
  return { enabled: true, applied: true };
}

// One run at a time on this server (enforced through the database status): a run drives a real browser against an external
// site, so parallel runs would compete for resources and interfere with each other.
let activeRun = null; // { runId, promise }: the run executing in this process (used by tests to wait)

function requireProject(projectId) {
  const project = findProjectById(projectId);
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

/** Public execution settings (no secrets). */
export function getExecutionStatus() {
  return {
    browser: 'chromium',
    headless: env.execution.headless,
    actionTimeoutMs: env.execution.actionTimeoutMs,
    navigationTimeoutMs: env.execution.navigationTimeoutMs,
    testTimeoutMs: env.execution.testTimeoutMs,
    supportedTargets: supportedTargets(),
    runInProgress: runs.hasRunningRun(),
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
export function getExecutionPlan(projectId) {
  const project = requireProject(projectId);
  const counts = testCaseRepository.countTestCasesByStatus(projectId);
  const adapter = findAdapter(project.applicationUrl);
  const approved = testCaseRepository.findTestCases({ projectId, status: 'APPROVED' });
  const items = adapter ? planTestCases(adapter, approved, authOptions(project, adapter)).map(describePlan) : [];
  return {
    project: { id: project.id, name: project.name, applicationUrl: project.applicationUrl },
    authentication: authenticationInfo(project, adapter),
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
    runInProgress: runs.hasRunningRun(),
  };
}

const STATUS_WORD = { PENDING: 'pending review', REJECTED: 'rejected', APPROVED: 'approved' };

/**
 * The project's test cases that are not approved (and not already selected), recorded in a
 * run without being executed: BLOCKED with the planner's reason when the target does not
 * support them, otherwise SKIPPED because they are not approved. Never queued for the browser.
 */
function planNotApproved(adapter, projectId, selected, options) {
  const taken = new Set(selected.map((tc) => tc.id));
  return testCaseRepository
    .findTestCases({ projectId })
    .filter((tc) => !taken.has(tc.id) && tc.reviewStatus !== 'APPROVED')
    .map((testCase) => {
      const plan = planTestCase(adapter, testCase, options);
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
export function getCompatibility(projectId) {
  const project = requireProject(projectId);
  const adapter = findAdapter(project.applicationUrl);
  const all = testCaseRepository.findTestCases({ projectId }).sort((a, b) => a.id - b.id);
  const items = adapter
    ? planTestCases(adapter, all, authOptions(project, adapter)).map((p) => ({ ...describePlan(p), reviewStatus: p.testCase.reviewStatus }))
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
  const project = requireProject(projectId);
  const adapter = requireAdapter(project);
  // Generic targets can be any site: re-check right before the browser starts that the URL
  // is still public (including DNS), as at project creation. Done before the run lock below,
  // so the check-and-create that follows stays synchronous.
  if (adapter.publicWebTarget) {
    try {
      await assertSafeApplicationUrl(project.applicationUrl);
    } catch (error) {
      throw new ApiError(422, `The application URL cannot be tested: ${error.message}`, { code: 'TARGET_NOT_REACHABLE' });
    }
  }

  if (runs.hasRunningRun()) {
    throw new ApiError(409, 'A test run is already in progress. Wait for it to finish or cancel it.', { code: 'RUN_IN_PROGRESS' });
  }

  let selected;
  if (testCaseIds?.length) {
    const wanted = [...new Set(testCaseIds)];
    const found = wanted.map((id) => testCaseRepository.findTestCase(id));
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
    selected = testCaseRepository.findTestCases({ projectId, status: 'APPROVED' }).sort((a, b) => a.id - b.id);
  }
  if (!selected.length) {
    throw new ApiError(400, 'This project has no approved test cases. Review and approve test cases before running them.', {
      code: 'NO_APPROVED_TEST_CASES',
    });
  }

  const options = authOptions(project, adapter);
  let items = planTestCases(adapter, selected, options);
  if (includeNotApproved) items = [...items, ...planNotApproved(adapter, projectId, selected, options)].sort((a, b) => a.testCase.id - b.testCase.id);
  const settings = settingsSnapshot();
  // Decrypted in memory for this run only; problems (e.g. unreadable credentials) are reported per test.
  const auth = options.authenticated ? loadRunAuthentication(project.id) : null;
  if (auth) settings.authentication = { enabled: true, loginUrl: auth.loginUrl, ...(auth.problem ? { problem: auth.problem } : {}) };
  const runId = runs.createRun({
    projectId: project.id,
    browser: adapter.browser,
    targetUrl: project.applicationUrl,
    adapterId: adapter.id,
    settings,
    items,
  });
  const scenarios = new Map(adapter.scenarios.map((s) => [s.id, s]));

  const promise = executeRun(runId, { adapter, scenarios, settings, auth })
    .catch((error) => console.error(`[execution] run ${runId} crashed:`, error?.message || error))
    .finally(() => {
      if (activeRun?.runId === runId) activeRun = null;
    });
  activeRun = { runId, promise };
  return runs.findRun(runId);
}

function requireRun(runId) {
  const run = runs.findRun(runId);
  if (!run) throw new ApiError(404, 'Test run not found.', { code: 'RUN_NOT_FOUND' });
  return run;
}

export function getRun(runId) {
  const run = requireRun(runId);
  return { ...run, results: runs.findResults(runId) };
}

/** Latest execution result per test case (optionally of one project). */
export function latestResults({ projectId } = {}) {
  if (projectId) requireProject(projectId);
  return runs.findLatestResults({ projectId });
}

export const listRuns = ({ projectId } = {}) => {
  if (projectId) requireProject(projectId);
  return runs.findRuns({ projectId });
};

export function cancelRun(runId) {
  const run = requireRun(runId);
  if (run.status !== 'running') throw new ApiError(409, 'This run has already finished.', { code: 'RUN_FINISHED' });
  runs.requestCancel(runId);
  return runs.findRun(runId);
}

export function getResult(resultId) {
  const result = runs.findResult(resultId);
  if (!result) throw new ApiError(404, 'Test result not found.', { code: 'RESULT_NOT_FOUND' });
  const { screenshotFile, ...publicResult } = result;
  const testCase = testCaseRepository.findTestCase(result.testCaseId);
  return { ...publicResult, testCase };
}

const SCREENSHOT_FILE = /^project-\d+\/run-\d+\/result-\d+\.png$/;

/** Absolute path of a result's screenshot. The stored name is validated so no other file can be served. */
export function getScreenshotPath(resultId) {
  const result = runs.findResult(resultId);
  if (!result) throw new ApiError(404, 'Test result not found.', { code: 'RESULT_NOT_FOUND' });
  if (!result.screenshotFile || !SCREENSHOT_FILE.test(result.screenshotFile)) {
    throw new ApiError(404, 'This result has no screenshot.', { code: 'SCREENSHOT_NOT_FOUND' });
  }
  const root = path.resolve(env.screenshotsDir);
  const file = path.resolve(root, result.screenshotFile);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    throw new ApiError(404, 'The screenshot file is missing.', { code: 'SCREENSHOT_NOT_FOUND' });
  }
  return file;
}

/** Removes a project's screenshots (called after the project row is deleted). */
export async function deleteProjectScreenshots(projectId) {
  await fs.promises.rm(path.join(env.screenshotsDir, `project-${projectId}`), { recursive: true, force: true });
}

/** Tests only: resolves when the active run (if any) has finished. */
export const waitForActiveRun = () => activeRun?.promise ?? Promise.resolve();
