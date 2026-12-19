// Data access for Playwright test runs and their per-test-case results.
import { getDb, now, storesFilesOnDisk, transaction } from './database.js';
import { insertScreenshotRow, readScreenshot, writeScreenshotFile } from './screenshotStore.js';

const parseJson = (value, fallback) => {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
};

/** True for a result recorded for a test case that was not approved (it was never executed). */
export const isNotApprovedReason = (reason) =>
  typeof reason === 'string' &&
  (/Not executed \(review status: [a-z ]+\)\.$/.test(reason) || /^Not executed: the test case is (pending review|rejected)/.test(reason));

/** API shape of a run (camelCase). */
const toRun = (row) => ({
  id: row.id,
  projectId: row.project_id,
  projectName: row.project_name ?? undefined,
  status: row.status,
  browser: row.browser,
  targetUrl: row.target_url,
  adapterId: row.adapter_id,
  total: row.total,
  passed: row.passed,
  failed: row.failed,
  blocked: row.blocked,
  skipped: row.skipped,
  completedCount: row.passed + row.failed + row.blocked + row.skipped,
  // Parts of `blocked` / `skipped` that are test cases recorded without approval (never executed).
  notApprovedBlocked: row.not_approved_blocked ?? 0,
  notApprovedSkipped: row.not_approved_skipped ?? 0,
  settings: parseJson(row.settings_json, {}),
  errorMessage: row.error_message,
  cancelRequested: Boolean(row.cancel_requested),
  createdAt: row.created_at,
  startedAt: row.started_at,
  completedAt: row.completed_at,
});

/** API shape of a result. `screenshotPath` is the stored screenshot name (file locally, database row in production). */
const toResult = (row, { withLogs = false } = {}) => ({
  id: row.id,
  runId: row.run_id,
  testCaseId: row.test_case_id,
  position: row.position,
  status: row.status,
  title: row.title,
  module: row.module,
  expectedResult: row.expected_result,
  scenarioId: row.scenario_id,
  scenarioTitle: row.scenario_title,
  actualResult: row.actual_result,
  reason: row.reason,
  notApproved: isNotApprovedReason(row.reason),
  errorDetails: row.error_details,
  checks: parseJson(row.checks_json, []),
  ...(withLogs ? { logs: parseJson(row.logs_json, []) } : {}),
  hasScreenshot: Boolean(row.screenshot_file),
  screenshotPath: row.screenshot_file ? `screenshots/${row.screenshot_file}` : null,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  durationMs: row.duration_ms,
});

// Results recorded for test cases that were not approved when the run started (never executed).
// They are recognised by the reason text written by planNotApproved() in testRun.service.js.
// lower(...) LIKE keeps the case-insensitive match identical in SQLite and PostgreSQL. Boolean expression.
export const NOT_APPROVED_REASON_SQL = `(lower(x.reason) LIKE '%not executed (review status: %'
  OR lower(x.reason) LIKE 'not executed: the test case is pending review%' OR lower(x.reason) LIKE 'not executed: the test case is rejected%')`;

const RUN_SELECT = `SELECT r.*, p.name AS project_name,
  (SELECT COUNT(*) FROM test_run_results x WHERE x.run_id = r.id AND x.status = 'BLOCKED' AND ${NOT_APPROVED_REASON_SQL}) AS not_approved_blocked,
  (SELECT COUNT(*) FROM test_run_results x WHERE x.run_id = r.id AND x.status = 'SKIPPED' AND ${NOT_APPROVED_REASON_SQL}) AS not_approved_skipped
  FROM test_runs r JOIN projects p ON p.id = r.project_id`;

export async function hasRunningRun() {
  return Boolean(await getDb().prepare("SELECT 1 FROM test_runs WHERE status = 'running' LIMIT 1").get());
}

/**
 * Creates a run and its queued/blocked results in one transaction.
 * `items`: [{ testCase, plan: { action: 'run'|'block', scenario?, reason? } }]
 */
export async function createRun({ projectId, browser, targetUrl, adapterId, settings, items }) {
  return transaction(async (db) => {
    const timestamp = now();
    const blocked = items.filter((i) => i.plan.action === 'block').length;
    const skipped = items.filter((i) => i.plan.action === 'skip').length;
    const { lastInsertRowid: runId } = await db
      .prepare(
        `INSERT INTO test_runs (project_id, status, browser, target_url, adapter_id, total, blocked, skipped, settings_json, created_at, started_at)
         VALUES (?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`
      )
      .run(projectId, browser, targetUrl, adapterId, items.length, blocked, skipped, JSON.stringify(settings), timestamp, timestamp);
    const insert = db.prepare(
      `INSERT INTO test_run_results (run_id, test_case_id, position, status, title, module, expected_result,
                                     scenario_id, scenario_title, reason, actual_result, started_at, ended_at, duration_ms)
       VALUES (@runId, @testCaseId, @position, @status, @title, @module, @expected, @scenarioId, @scenarioTitle,
               @reason, @actual, @started, @ended, @duration)`
    );
    for (const [index, { testCase, plan }] of items.entries()) {
      // 'block' and 'skip' rows are final at creation and never reach the browser.
      const isBlocked = plan.action === 'block' || plan.action === 'skip';
      await insert.run({
        runId,
        testCaseId: testCase.id,
        position: index + 1,
        status: plan.action === 'skip' ? 'SKIPPED' : isBlocked ? 'BLOCKED' : 'QUEUED',
        title: testCase.title,
        module: testCase.module || '',
        expected: testCase.expectedResult,
        scenarioId: plan.scenario?.id ?? null,
        scenarioTitle: plan.scenario?.title ?? null,
        reason: isBlocked ? plan.reason : null,
        actual: isBlocked ? 'Not executed.' : null,
        started: isBlocked ? timestamp : null,
        ended: isBlocked ? timestamp : null,
        duration: isBlocked ? 0 : null,
      });
    }
    return Number(runId);
  });
}

export async function findRun(runId) {
  const row = await getDb().prepare(`${RUN_SELECT} WHERE r.id = ?`).get(runId);
  return row ? toRun(row) : null;
}

export async function findRuns({ projectId } = {}) {
  const rows = projectId
    ? await getDb().prepare(`${RUN_SELECT} WHERE r.project_id = ? ORDER BY r.id DESC LIMIT 500`).all(projectId)
    : await getDb().prepare(`${RUN_SELECT} ORDER BY r.id DESC LIMIT 500`).all();
  return rows.map(toRun);
}

export async function findResults(runId, { withLogs = false } = {}) {
  return (await getDb().prepare('SELECT * FROM test_run_results WHERE run_id = ? ORDER BY position').all(runId)).map((r) =>
    withLogs ? { ...toResult(r, { withLogs: true }), screenshotFile: r.screenshot_file } : toResult(r)
  );
}

export async function findResult(resultId) {
  const row = await getDb().prepare('SELECT * FROM test_run_results WHERE id = ?').get(resultId);
  return row ? { ...toResult(row, { withLogs: true }), screenshotFile: row.screenshot_file } : null;
}

/** Results still waiting to run, in order. */
export async function findQueuedResults(runId) {
  return (
    await getDb()
      .prepare("SELECT id, test_case_id, scenario_id FROM test_run_results WHERE run_id = ? AND status = 'QUEUED' ORDER BY position")
      .all(runId)
  ).map((r) => ({ id: r.id, testCaseId: r.test_case_id, scenarioId: r.scenario_id }));
}

export async function markResultRunning(resultId) {
  await getDb().prepare("UPDATE test_run_results SET status = 'RUNNING', started_at = ? WHERE id = ?").run(now(), resultId);
}

/**
 * Saves the final outcome of one result and refreshes the run counters. A failure screenshot
 * (`outcome.screenshot`: { data: Buffer, contentType }, named `outcome.screenshotFile`) is
 * written as a file locally (as before) or stored in the database in the same transaction.
 */
export async function finishResult(resultId, runId, outcome) {
  let screenshot = outcome.screenshot?.data?.length && outcome.screenshotFile ? outcome.screenshot : null;
  if (screenshot && storesFilesOnDisk()) {
    try {
      await writeScreenshotFile(outcome.screenshotFile, screenshot.data);
    } catch {
      screenshot = null; // never reference a screenshot that could not be saved
    }
  }
  await transaction(async (db) => {
    const ended = outcome.endedAt || now();
    await db
      .prepare(
        `UPDATE test_run_results
         SET status = @status, actual_result = @actual, reason = @reason, error_details = @error,
             checks_json = @checks, logs_json = @logs, screenshot_file = @screenshot,
             started_at = COALESCE(started_at, @ended), ended_at = @ended, duration_ms = @duration
         WHERE id = @id`
      )
      .run({
        id: resultId,
        status: outcome.status,
        actual: outcome.actualResult ?? null,
        reason: outcome.reason ?? null,
        error: outcome.errorDetails ?? null,
        checks: JSON.stringify(outcome.checks || []),
        logs: JSON.stringify(outcome.logs || []),
        screenshot: screenshot ? outcome.screenshotFile : null,
        ended,
        duration: outcome.durationMs ?? 0,
      });
    if (screenshot && !storesFilesOnDisk()) await insertScreenshotRow(db, resultId, screenshot, ended);
    await refreshCounts(db, runId);
  });
}

async function refreshCounts(db, runId) {
  await db
    .prepare(
      `UPDATE test_runs SET
         passed  = (SELECT COUNT(*) FROM test_run_results WHERE run_id = @runId AND status = 'PASSED'),
         failed  = (SELECT COUNT(*) FROM test_run_results WHERE run_id = @runId AND status = 'FAILED'),
         blocked = (SELECT COUNT(*) FROM test_run_results WHERE run_id = @runId AND status = 'BLOCKED'),
         skipped = (SELECT COUNT(*) FROM test_run_results WHERE run_id = @runId AND status = 'SKIPPED')
       WHERE id = @runId`
    )
    .run({ runId });
}

/** Marks every result that has not finished as SKIPPED with a reason. */
export async function skipUnfinished(runId, reason) {
  await transaction(async (db) => {
    await db
      .prepare(
        `UPDATE test_run_results SET status = 'SKIPPED', reason = ?, actual_result = 'Not executed.',
           ended_at = ?, duration_ms = COALESCE(duration_ms, 0)
         WHERE run_id = ? AND status IN ('QUEUED', 'RUNNING')`
      )
      .run(reason, now(), runId);
    await refreshCounts(db, runId);
  });
}

export async function finishRun(runId, status, errorMessage = null) {
  await getDb()
    .prepare("UPDATE test_runs SET status = ?, error_message = ?, completed_at = ? WHERE id = ? AND status = 'running'")
    .run(status, errorMessage, now(), runId);
}

export async function requestCancel(runId) {
  return (await getDb().prepare("UPDATE test_runs SET cancel_requested = 1 WHERE id = ? AND status = 'running'").run(runId)).changes > 0;
}

export async function isCancelRequested(runId) {
  return Boolean((await getDb().prepare('SELECT cancel_requested FROM test_runs WHERE id = ?').get(runId))?.cancel_requested);
}

/** Number of runs of a project. */
export async function countRunsByProject(projectId) {
  return (await getDb().prepare('SELECT COUNT(*) AS n FROM test_runs WHERE project_id = ?').get(projectId)).n;
}

/** The failure screenshot of a result: { contentType, data: Buffer }, or null when none is available. */
export async function findScreenshot(resultId) {
  const row = await getDb().prepare('SELECT screenshot_file FROM test_run_results WHERE id = ?').get(resultId);
  return row?.screenshot_file ? readScreenshot(resultId, row.screenshot_file) : null;
}

/**
 * Latest execution result of each test case (optionally of one project), newest run wins.
 * Execution status is kept apart from the review status of the test case.
 */
export async function findLatestResults({ projectId } = {}) {
  const rows = await getDb()
    .prepare(
      `SELECT rr.id, rr.run_id, rr.test_case_id, rr.status, rr.reason, rr.ended_at, rr.duration_ms, r.started_at AS run_started_at
       FROM test_run_results rr
       JOIN test_runs r ON r.id = rr.run_id
       JOIN test_cases tc ON tc.id = rr.test_case_id
       WHERE rr.id IN (SELECT MAX(id) FROM test_run_results GROUP BY test_case_id)
         AND (CAST(@projectId AS INTEGER) IS NULL OR tc.project_id = @projectId)
       ORDER BY rr.test_case_id`
    )
    .all({ projectId: projectId ?? null });
  return rows.map((r) => ({
    testCaseId: r.test_case_id,
    resultId: r.id,
    runId: r.run_id,
    status: r.status,
    reason: r.reason,
    executedAt: r.ended_at || r.run_started_at,
    durationMs: r.duration_ms,
  }));
}
