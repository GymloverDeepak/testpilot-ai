// Downloadable test execution reports (PDF, XLSX, CSV) built from a stored run.
// Reports only restate what the run recorded in SQLite; nothing is re-run or re-scored.
import fs from 'node:fs';
import path from 'node:path';

import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { findProjectById } from '../db/projectRepository.js';
import * as testCaseRepository from '../db/testCaseRepository.js';
import * as runs from '../db/testRunRepository.js';
import { buildXlsx, STYLE } from '../reports/xlsx.js';
import { buildPdf } from '../reports/pdf.js';

export const REPORT_FORMATS = {
  pdf: { type: 'application/pdf', ext: 'pdf' },
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  csv: { type: 'text/csv; charset=utf-8', ext: 'csv' },
};

const STATUS_LABEL = { PASSED: 'Passed', FAILED: 'Failed', BLOCKED: 'Blocked', SKIPPED: 'Skipped', QUEUED: 'Queued', RUNNING: 'Running' };
const REVIEW_LABEL = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };
const SCREENSHOT_FILE = /^project-\d+\/run-\d+\/result-\d+\.png$/;

const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** Absolute path of a result's screenshot, only if it is a valid file inside the screenshots folder. */
function screenshotFile(relative) {
  if (!relative || !SCREENSHOT_FILE.test(relative)) return null;
  const root = path.resolve(env.screenshotsDir);
  const file = path.resolve(root, relative);
  return file.startsWith(root + path.sep) && fs.existsSync(file) ? file : null;
}

function conclusionFor(summary, run, targetUrl) {
  const parts = [];
  if (run.status === 'running') parts.push('This run is still in progress; the numbers below are not final.');
  parts.push(
    `${summary.executed} of ${summary.total} test cases were executed in a real ${run.browser === 'chromium' ? 'Chromium' : run.browser} browser against ${targetUrl}: ` +
      `${summary.passed} passed and ${summary.failed} failed.`
  );
  if (summary.blocked) {
    parts.push(
      `${summary.blocked} test case${summary.blocked === 1 ? ' was' : 's were'} blocked and not executed (or only partly verifiable) ` +
        'because the target does not offer the feature they describe or no reviewed automation matches them; each has its reason in the details.'
    );
  }
  if (summary.notApproved) {
    parts.push(
      `${summary.notApproved} of the blocked or skipped test cases ${summary.notApproved === 1 ? 'was' : 'were'} not approved when the run started and ${summary.notApproved === 1 ? 'was' : 'were'} never executed.`
    );
  }
  if (summary.skipped) parts.push(`${summary.skipped} test case${summary.skipped === 1 ? ' was' : 's were'} skipped and not executed.`);
  if (summary.failed) {
    parts.push(
      'Each failed test case lists its expected and actual result, the check that failed and, where captured, a screenshot. ' +
        'Review them to decide whether the application or the test case needs to change.'
    );
  } else if (summary.executed) {
    parts.push('No executed test case failed.');
  }
  if (run.status === 'cancelled') parts.push('The run was cancelled before it finished.');
  if (run.status === 'failed' && run.errorMessage) parts.push(`The run did not complete: ${run.errorMessage}`);
  return parts.join(' ');
}

/** Everything a report shows, from the stored run. */
export function buildReportData(runId) {
  const run = runs.findRun(runId);
  if (!run) throw new ApiError(404, 'Test run not found.', { code: 'RUN_NOT_FOUND' });
  const project = findProjectById(run.projectId);
  const results = runs.findResults(runId, { withLogs: true }).map((r) => {
    const testCase = testCaseRepository.findTestCase(r.testCaseId);
    const { screenshotFile: relative, ...rest } = r;
    return {
      ...rest,
      statusLabel: STATUS_LABEL[r.status] || r.status,
      reviewStatus: testCase ? REVIEW_LABEL[testCase.reviewStatus] || testCase.reviewStatus : 'Deleted',
      screenshotAbs: screenshotFile(relative),
    };
  });
  const count = (status) => results.filter((r) => r.status === status).length;
  const summary = {
    total: results.length,
    passed: count('PASSED'),
    failed: count('FAILED'),
    blocked: count('BLOCKED'),
    skipped: count('SKIPPED'),
    unfinished: count('QUEUED') + count('RUNNING'),
    // Recorded for test cases that were not approved: never executed (part of blocked / skipped).
    notApproved: results.filter((r) => r.notApproved).length,
  };
  summary.executed = summary.passed + summary.failed;
  summary.passRate = percent(summary.passed, summary.total);
  summary.passRateExecuted = percent(summary.passed, summary.executed);
  const durationMs = run.completedAt ? new Date(run.completedAt) - new Date(run.startedAt) : null;
  const targetUrl = run.targetUrl || project?.applicationUrl || '';
  return {
    generatedAt: new Date().toISOString(),
    project: { id: run.projectId, name: run.projectName || project?.name || `Project ${run.projectId}`, applicationUrl: targetUrl },
    run: { ...run, durationMs },
    summary,
    results,
    conclusion: conclusionFor(summary, run, targetUrl),
  };
}

// ---------- formatting helpers shared by the formats ----------
export const formatDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
};
export const formatDuration = (ms) => {
  if (ms === null || ms === undefined) return '';
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
};
const logText = (logs = []) => logs.map((l) => `[${(l.at / 1000).toFixed(1)}s] ${String(l.level).toUpperCase()}: ${l.message}`).join('\n');
const checksText = (checks = []) => checks.map((c) => `${c.status.toUpperCase()}: ${c.label}${c.actual ? ` (${c.actual})` : ''}`).join('\n');

const DETAIL_COLUMNS = [
  ['Test Case ID', (r) => `TC-${r.testCaseId}`, 12],
  ['Title', (r) => r.title, 40],
  ['Module', (r) => r.module, 22],
  ['Review Status', (r) => r.reviewStatus, 13],
  ['Execution Status', (r) => r.statusLabel, 14],
  ['Expected Result', (r) => r.expectedResult, 50],
  ['Actual Result', (r) => r.actualResult, 50],
  ['Reason', (r) => r.reason, 50],
  ['Error Details', (r) => r.errorDetails, 50],
  ['Checks', (r) => checksText(r.checks), 50],
  ['Automation Scenario', (r) => r.scenarioTitle, 30],
  ['Started At', (r) => formatDateTime(r.startedAt), 24],
  ['Ended At', (r) => formatDateTime(r.endedAt), 24],
  ['Duration (ms)', (r) => r.durationMs, 13],
  ['Screenshot Path', (r) => r.screenshotPath, 36],
];

// ---------- CSV ----------
// Cells that a spreadsheet would treat as a formula are prefixed with ' (CSV injection).
const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(data) {
  const header = ['Execution ID', 'Project', 'Target URL', ...DETAIL_COLUMNS.map(([h]) => h)];
  const rows = data.results.map((r) => [`RUN-${data.run.id}`, data.project.name, data.project.applicationUrl, ...DETAIL_COLUMNS.map(([, get]) => get(r))]);
  // BOM so Excel reads UTF-8; CRLF line endings per RFC 4180.
  return Buffer.from(`﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8');
}

// ---------- XLSX ----------
export function toXlsx(data) {
  const { run, summary, project } = data;
  const H = (v) => ({ v, style: STYLE.header });
  const L = (v) => ({ v, style: STYLE.label });
  const W = (v) => ({ v, style: STYLE.wrap });
  const S = (r) => ({ v: r.statusLabel, style: STYLE[r.status] || STYLE.default });

  const summaryRows = [
    [{ v: 'TestPilot AI - Test Execution Report', style: STYLE.title }],
    [],
    [L('Project'), project.name],
    [L('Target website'), project.applicationUrl],
    [L('Execution ID'), `RUN-${run.id}`],
    [L('Run status'), run.status],
    [L('Browser'), run.browser],
    [L('Started'), formatDateTime(run.startedAt)],
    [L('Completed'), formatDateTime(run.completedAt)],
    [L('Duration'), formatDuration(run.durationMs)],
    [L('Report generated'), formatDateTime(data.generatedAt)],
    [],
    [H('Metric'), H('Value')],
    [L('Total test cases'), summary.total],
    [{ v: 'Passed', style: STYLE.PASSED }, summary.passed],
    [{ v: 'Failed', style: STYLE.FAILED }, summary.failed],
    [{ v: 'Blocked', style: STYLE.BLOCKED }, summary.blocked],
    [{ v: 'Skipped', style: STYLE.SKIPPED }, summary.skipped],
    [L('Executed (passed + failed)'), summary.executed],
    [L('Not approved, never executed (part of blocked / skipped)'), summary.notApproved],
    [L('Pass rate of all test cases (%)'), summary.passRate],
    [L('Pass rate of executed test cases (%)'), summary.passRateExecuted],
    [],
    [L('Conclusion')],
    [W(data.conclusion)],
  ];

  const detailRows = [
    DETAIL_COLUMNS.map(([h]) => H(h)),
    ...data.results.map((r) =>
      DETAIL_COLUMNS.map(([h, get]) => (h === 'Execution Status' ? S(r) : h === 'Duration (ms)' ? get(r) ?? '' : W(get(r) ?? '')))
    ),
  ];

  const logRows = [[H('Test Case ID'), H('Title'), H('Execution Status'), H('Time (s)'), H('Level'), H('Message')]];
  for (const r of data.results) {
    if (!r.logs?.length) {
      logRows.push([`TC-${r.testCaseId}`, W(r.title), S(r), '', '', W(r.reason || 'No browser logs: not executed.')]);
      continue;
    }
    for (const l of r.logs) logRows.push([`TC-${r.testCaseId}`, W(r.title), S(r), Math.round(l.at / 100) / 10, String(l.level).toUpperCase(), W(l.message)]);
  }

  return buildXlsx([
    { name: 'Summary', columns: [{ width: 36 }, { width: 70 }], rows: summaryRows },
    { name: 'Test Cases', columns: DETAIL_COLUMNS.map(([, , w]) => ({ width: w })), rows: detailRows, freezeHeader: true, autoFilter: true },
    { name: 'Execution Logs', columns: [{ width: 12 }, { width: 40 }, { width: 14 }, { width: 9 }, { width: 8 }, { width: 90 }], rows: logRows, freezeHeader: true, autoFilter: true },
  ]);
}

/** Builds a report file: { buffer, contentType, filename }. */
export async function buildReport(runId, format) {
  const spec = REPORT_FORMATS[format];
  if (!spec) throw new ApiError(400, 'Unsupported report format.', { code: 'INVALID_FORMAT' });
  const data = buildReportData(runId);
  let buffer;
  if (format === 'csv') buffer = toCsv(data);
  else if (format === 'xlsx') buffer = toXlsx(data);
  else buffer = await buildPdf(data, { formatDateTime, formatDuration });
  const slug = data.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
  return { buffer, contentType: spec.type, filename: `testpilot-report-${slug}-run-${data.run.id}.${spec.ext}` };
}
