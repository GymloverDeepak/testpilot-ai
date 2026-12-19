// HTTP handlers for test case generation, listing and review.
import * as testCases from '../services/testCase.service.js';
import * as generation from '../services/testGeneration.service.js';

// ----- Project-scoped (/api/projects/:id/...) -----

export async function analyzeProject(req, res) {
  const summary = await generation.analyzeProject(req.validated.params.id);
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

export async function listProjectTestCases(req, res) {
  const data = await testCases.listTestCases({ ...req.validated.query, projectId: req.validated.params.id });
  res.json({ success: true, message: 'Test cases retrieved successfully', data: data.testCases, counts: data.counts });
}

export async function listProjectGenerations(req, res) {
  res.json({ success: true, message: 'Generations retrieved successfully', data: await testCases.listGenerations(req.validated.params.id) });
}

// ----- /api/test-cases -----

export async function listTestCases(req, res) {
  const data = await testCases.listTestCases(req.validated.query);
  res.json({ success: true, message: 'Test cases retrieved successfully', data: data.testCases, counts: data.counts });
}

export async function getTestCaseCounts(req, res) {
  res.json({ success: true, message: 'Test case counts retrieved successfully', data: await testCases.getTestCaseCounts() });
}

export async function getTestCase(req, res) {
  res.json({ success: true, message: 'Test case retrieved successfully', data: await testCases.getTestCase(req.validated.params.testCaseId) });
}

export async function updateTestCase(req, res) {
  const data = await testCases.updateTestCase(req.validated.params.testCaseId, req.validated.body);
  res.json({ success: true, message: 'Test case updated. It needs review again.', data });
}

export async function approveTestCase(req, res) {
  const data = await testCases.approveTestCase(req.validated.params.testCaseId, req.validated.body.projectId);
  res.json({ success: true, message: 'Test case approved', data });
}

export async function rejectTestCase(req, res) {
  const data = await testCases.rejectTestCase(req.validated.params.testCaseId, req.validated.body.projectId);
  res.json({ success: true, message: 'Test case rejected', data });
}

// ----- /api/test-generations -----

export async function getGeneration(req, res) {
  res.json({ success: true, message: 'Generation retrieved successfully', data: await testCases.getGeneration(req.validated.params.generationId) });
}
