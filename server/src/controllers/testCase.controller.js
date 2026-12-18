// HTTP handlers for test case generation, listing and review.
import * as testCases from '../services/testCase.service.js';
import * as generation from '../services/testGeneration.service.js';

// ----- Project-scoped (/api/projects/:id/...) -----

export function analyzeProject(req, res) {
  const summary = generation.analyzeProject(req.validated.params.id);
  res.json({ success: true, message: 'Project context prepared', data: summary });
}

export async function generateTestCases(req, res) {
  const result = await generation.generateTestCases(req.validated.params.id, req.validated.body);
  const { generatedCount, requestedCount } = result.generation;
  res.status(201).json({
    success: true,
    message: `Generated ${generatedCount} of ${requestedCount} requested test case${requestedCount === 1 ? '' : 's'}`,
    data: result,
  });
}

export function listProjectTestCases(req, res) {
  const data = testCases.listTestCases({ ...req.validated.query, projectId: req.validated.params.id });
  res.json({ success: true, message: 'Test cases retrieved successfully', data: data.testCases, counts: data.counts });
}

export function listProjectGenerations(req, res) {
  res.json({ success: true, message: 'Generations retrieved successfully', data: testCases.listGenerations(req.validated.params.id) });
}

// ----- /api/test-cases -----

export function listTestCases(req, res) {
  const data = testCases.listTestCases(req.validated.query);
  res.json({ success: true, message: 'Test cases retrieved successfully', data: data.testCases, counts: data.counts });
}

export function getTestCaseCounts(req, res) {
  res.json({ success: true, message: 'Test case counts retrieved successfully', data: testCases.getTestCaseCounts() });
}

export function getTestCase(req, res) {
  res.json({ success: true, message: 'Test case retrieved successfully', data: testCases.getTestCase(req.validated.params.testCaseId) });
}

export function updateTestCase(req, res) {
  const data = testCases.updateTestCase(req.validated.params.testCaseId, req.validated.body);
  res.json({ success: true, message: 'Test case updated. It needs review again.', data });
}

export function approveTestCase(req, res) {
  const data = testCases.approveTestCase(req.validated.params.testCaseId, req.validated.body.projectId);
  res.json({ success: true, message: 'Test case approved', data });
}

export function rejectTestCase(req, res) {
  const data = testCases.rejectTestCase(req.validated.params.testCaseId, req.validated.body.projectId);
  res.json({ success: true, message: 'Test case rejected', data });
}

// ----- /api/test-generations -----

export function getGeneration(req, res) {
  res.json({ success: true, message: 'Generation retrieved successfully', data: testCases.getGeneration(req.validated.params.generationId) });
}
