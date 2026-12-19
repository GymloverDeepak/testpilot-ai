// Read-only aggregate queries for the dashboard (plus the report export log).
// Every number comes straight from SQLite; nothing here writes test data.
//
// Counting rules (documented in docs/PROJECT_MASTER.md, "Dashboard calculations"):
// - Review status (PENDING / APPROVED / REJECTED) comes from test_cases only.
// - Execution results (PASSED / FAILED / BLOCKED / SKIPPED) come from test_run_results only.
//   Every stored result is counted exactly once (a test case run 3 times has 3 results).
// - Results recorded for test cases that were not approved (never executed) are counted
//   separately as "not approved" and are excluded from the latest-result-per-test-case summary.
// - Latest result per test case: the result from the most recent run (highest run id) that
//   includes the test case, ignoring not-approved recordings and unfinished (QUEUED/RUNNING) rows.
// - Pass rate = PASSED / (PASSED + FAILED) of finished results. Blocked and skipped results are
//   never counted as passed and are not in the denominator; the denominator is returned too.
// - Active project = a project with at least one test run started in the last 30 days.
import { getDb, now } from './database.js';
import { NOT_APPROVED_REASON_SQL } from './testRunRepository.js';

const FINISHED = `('PASSED', 'FAILED', 'BLOCKED', 'SKIPPED')`;
const ACTIVE_DAYS = 30;

/** `AND <column> = @projectId` when a project is selected. */
const scope = (column, projectId) => (projectId ? `AND ${column} = @projectId` : '');

export function recordReportExport(runId, format) {
  getDb().prepare('INSERT INTO report_exports (run_id, format, created_at) VALUES (?, ?, ?)').run(runId, format, now());
}

const emptyResults = () => ({ PASSED: 0, FAILED: 0, BLOCKED: 0, SKIPPED: 0 });

export function getDashboardData({ projectId } = {}) {
  const db = getDb();
  const p = { projectId: projectId ?? null };

  // Projects with their own counts (always one row per project: no double counting).
  const projects = db
    .prepare(
      `SELECT p.id, p.name, p.application_url AS applicationUrl, p.created_at AS createdAt,
         (SELECT COUNT(*) FROM test_cases t WHERE t.project_id = p.id) AS testCases,
         (SELECT COUNT(*) FROM test_cases t WHERE t.project_id = p.id AND t.review_status = 'PENDING') AS pending,
         (SELECT COUNT(*) FROM test_cases t WHERE t.project_id = p.id AND t.review_status = 'APPROVED') AS approved,
         (SELECT COUNT(*) FROM test_cases t WHERE t.project_id = p.id AND t.review_status = 'REJECTED') AS rejected,
         (SELECT COUNT(*) FROM test_runs r WHERE r.project_id = p.id) AS runs,
         (SELECT MAX(r.started_at) FROM test_runs r WHERE r.project_id = p.id) AS lastRunAt,
         (SELECT COUNT(*) FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE r.project_id = p.id AND x.status = 'PASSED') AS passed,
         (SELECT COUNT(*) FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE r.project_id = p.id AND x.status = 'FAILED') AS failed,
         (SELECT COUNT(*) FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE r.project_id = p.id AND x.status = 'BLOCKED') AS blocked,
         (SELECT COUNT(*) FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE r.project_id = p.id AND x.status = 'SKIPPED') AS skipped
       FROM projects p WHERE 1 = 1 ${scope('p.id', projectId)} ORDER BY p.id`
    )
    .all(p);
  const activeSince = new Date(Date.now() - ACTIVE_DAYS * 86400000).toISOString();
  const activeProjects = projects.filter((row) => row.lastRunAt && row.lastRunAt >= activeSince).length;

  // Review status of test cases.
  const review = { total: 0, PENDING: 0, APPROVED: 0, REJECTED: 0 };
  for (const row of db.prepare(`SELECT review_status AS s, COUNT(*) AS n FROM test_cases WHERE 1 = 1 ${scope('project_id', projectId)} GROUP BY review_status`).all(p)) {
    review[row.s] = row.n;
    review.total += row.n;
  }

  // Runs.
  const runRow = db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'running'), 0) AS running, COALESCE(SUM(status = 'completed'), 0) AS completed,
              COALESCE(SUM(status IN ('failed', 'cancelled')), 0) AS stopped
       FROM test_runs WHERE 1 = 1 ${scope('project_id', projectId)}`
    )
    .get(p);
  const latestRow = db
    .prepare(
      `SELECT r.id, r.project_id AS projectId, p.name AS projectName, r.status, r.target_url AS targetUrl, r.started_at AS startedAt, r.completed_at AS completedAt,
              r.total, r.passed, r.failed, r.blocked, r.skipped
       FROM test_runs r JOIN projects p ON p.id = r.project_id WHERE 1 = 1 ${scope('r.project_id', projectId)} ORDER BY r.id DESC LIMIT 1`
    )
    .get(p);

  // Every stored result, counted once.
  const results = { ...emptyResults(), total: 0, unfinished: 0, notApproved: 0, executedInBrowser: 0 };
  for (const row of db
    .prepare(`SELECT x.status AS s, COUNT(*) AS n FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE 1 = 1 ${scope('r.project_id', projectId)} GROUP BY x.status`)
    .all(p)) {
    if (row.s in results) results[row.s] = row.n;
    else results.unfinished += row.n;
    results.total += row.n;
  }
  const extra = db
    .prepare(
      `SELECT COALESCE(SUM(${NOT_APPROVED_REASON_SQL}), 0) AS notApproved,
              COALESCE(SUM(x.status IN ('PASSED', 'FAILED') OR (x.status = 'BLOCKED' AND x.scenario_id IS NOT NULL)), 0) AS executedInBrowser
       FROM test_run_results x JOIN test_runs r ON r.id = x.run_id WHERE 1 = 1 ${scope('r.project_id', projectId)}`
    )
    .get(p);
  results.notApproved = extra.notApproved;
  results.executedInBrowser = extra.executedInBrowser;
  results.passRateDenominator = results.PASSED + results.FAILED;
  results.passRate = results.passRateDenominator ? Math.round((results.PASSED / results.passRateDenominator) * 1000) / 10 : null;

  // Latest result per test case (see the rule at the top).
  const latest = { ...emptyResults(), testCasesWithResult: 0 };
  for (const row of db
    .prepare(
      `WITH ranked AS (
         SELECT x.status, ROW_NUMBER() OVER (PARTITION BY x.test_case_id ORDER BY x.run_id DESC, x.id DESC) AS rn
         FROM test_run_results x JOIN test_runs r ON r.id = x.run_id
         WHERE x.status IN ${FINISHED} AND NOT COALESCE(${NOT_APPROVED_REASON_SQL}, 0) ${scope('r.project_id', projectId)}
       )
       SELECT status AS s, COUNT(*) AS n FROM ranked WHERE rn = 1 GROUP BY status`
    )
    .all(p)) {
    latest[row.s] = row.n;
    latest.testCasesWithResult += row.n;
  }
  latest.neverExecuted = Math.max(0, review.total - latest.testCasesWithResult);

  // Run history (oldest first, last 50 runs) for the charts.
  const history = db
    .prepare(
      `SELECT * FROM (
         SELECT r.id, r.project_id AS projectId, p.name AS projectName, r.status, r.started_at AS startedAt, r.completed_at AS completedAt,
                r.total, r.passed, r.failed, r.blocked, r.skipped
         FROM test_runs r JOIN projects p ON p.id = r.project_id WHERE 1 = 1 ${scope('r.project_id', projectId)} ORDER BY r.id DESC LIMIT 50
       ) ORDER BY id`
    )
    .all(p);

  return {
    projectId: projectId ?? null,
    generatedAt: now(),
    projects: { total: projects.length, active: activeProjects, activeDays: ACTIVE_DAYS, list: projects },
    review,
    runs: { ...runRow, latest: latestRow || null },
    results,
    latest,
    history,
    activity: getActivity({ projectId }),
  };
}

/**
 * Real events, newest first: projects created, test case generations, approvals and
 * rejections (grouped per project, action and minute), finished runs and generated reports.
 */
export function getActivity({ projectId, limit = 20 } = {}) {
  const db = getDb();
  const p = { projectId: projectId ?? null, limit };
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT 'project-created' AS type, p.created_at AS at, p.id AS projectId, p.name AS projectName, NULL AS runId, 1 AS count, NULL AS detail
         FROM projects p WHERE 1 = 1 ${scope('p.id', projectId)}
         UNION ALL
         SELECT CASE g.generation_status WHEN 'failed' THEN 'generation-failed' ELSE 'test-cases-generated' END,
                COALESCE(g.completed_at, g.created_at), g.project_id, p.name, NULL, g.generated_count, g.model_name
         FROM test_generations g JOIN projects p ON p.id = g.project_id WHERE g.generation_status != 'running' ${scope('g.project_id', projectId)}
         UNION ALL
         SELECT CASE h.action WHEN 'APPROVE' THEN 'test-cases-approved' ELSE 'test-cases-rejected' END,
                MAX(h.changed_at), t.project_id, p.name, NULL, COUNT(*), NULL
         FROM test_case_review_history h JOIN test_cases t ON t.id = h.test_case_id JOIN projects p ON p.id = t.project_id
         WHERE h.action IN ('APPROVE', 'REJECT') ${scope('t.project_id', projectId)}
         GROUP BY t.project_id, h.action, substr(h.changed_at, 1, 16)
         UNION ALL
         SELECT 'run-' || r.status, COALESCE(r.completed_at, r.started_at), r.project_id, p.name, r.id, r.total,
                r.passed || '/' || r.failed || '/' || r.blocked || '/' || r.skipped
         FROM test_runs r JOIN projects p ON p.id = r.project_id WHERE 1 = 1 ${scope('r.project_id', projectId)}
         UNION ALL
         SELECT 'report-generated', MAX(e.created_at), r.project_id, p.name, e.run_id, COUNT(*), group_concat(DISTINCT e.format)
         FROM report_exports e JOIN test_runs r ON r.id = e.run_id JOIN projects p ON p.id = r.project_id
         WHERE 1 = 1 ${scope('r.project_id', projectId)}
         GROUP BY e.run_id, substr(e.created_at, 1, 16)
       ) ORDER BY at DESC LIMIT @limit`
    )
    .all(p);
  return rows.map((row, i) => ({ id: `${row.type}-${row.runId ?? row.projectId}-${row.at}-${i}`, ...row }));
}
