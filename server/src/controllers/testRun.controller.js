// HTTP handlers for test execution (Phase 5).
import * as service from '../services/testRun.service.js';
import { buildReport } from '../services/report.service.js';
import { recordReportExport } from '../db/dashboardRepository.js';
import ApiError from '../utils/ApiError.js';

export function getExecutionStatus(req, res) {
  res.json({ success: true, message: 'Execution status', data: service.getExecutionStatus() });
}

export function getExecutionPlan(req, res) {
  res.json({ success: true, message: 'Execution plan prepared', data: service.getExecutionPlan(req.validated.params.id) });
}

export function getCompatibility(req, res) {
  res.json({ success: true, message: 'Execution compatibility checked', data: service.getCompatibility(req.validated.params.id) });
}

export async function startRun(req, res) {
  const run = await service.startRun(req.validated.params.id, req.validated.body);
  res.status(202).json({ success: true, message: 'Test run started', data: run });
}

export function listProjectRuns(req, res) {
  res.json({ success: true, message: 'Test runs retrieved successfully', data: service.listRuns({ projectId: req.validated.params.id }) });
}

export function listRuns(req, res) {
  res.json({ success: true, message: 'Test runs retrieved successfully', data: service.listRuns(req.validated.query) });
}

export function getRun(req, res) {
  res.json({ success: true, message: 'Test run retrieved successfully', data: service.getRun(req.validated.params.runId) });
}

export function cancelRun(req, res) {
  res.json({ success: true, message: 'Cancellation requested', data: service.cancelRun(req.validated.params.runId) });
}

export function getResult(req, res) {
  res.json({ success: true, message: 'Test result retrieved successfully', data: service.getResult(req.validated.params.resultId) });
}

export function getScreenshot(req, res, next) {
  const file = service.getScreenshotPath(req.validated.params.resultId);
  res.set('Cache-Control', 'private, max-age=3600');
  res.set('X-Content-Type-Options', 'nosniff');
  res.type('png').sendFile(file, (err) => err && next(err));
}

/** Downloads a run's report as PDF, XLSX or CSV. */
export async function downloadReport(req, res) {
  const run = service.getRun(req.validated.params.runId); // 404 when missing
  if (run.status === 'running') {
    throw new ApiError(409, 'The run is still in progress. Download the report when it has finished.', { code: 'RUN_IN_PROGRESS' });
  }
  const { buffer, contentType, filename } = await buildReport(run.id, req.validated.query.format);
  recordReportExport(run.id, req.validated.query.format);
  res.set('Content-Type', contentType);
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.set('Content-Length', String(buffer.length));
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}

export function latestResults(req, res) {
  res.json({ success: true, message: 'Latest execution results', data: service.latestResults(req.validated.query) });
}
