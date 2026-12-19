// Test case listing, editing and human review (approve / reject).
// Generated test cases are suggestions until a person approves them; nothing
// here executes them.
import ApiError from '../utils/ApiError.js';
import * as repository from '../db/testCaseRepository.js';
import { findProjectById } from '../db/projectRepository.js';

// Allowed review transitions: action -> { from: [...], to }.
const TRANSITIONS = {
  APPROVE: { from: ['PENDING', 'REJECTED'], to: 'APPROVED' },
  REJECT: { from: ['PENDING', 'APPROVED'], to: 'REJECTED' },
};

const notFound = () => new ApiError(404, 'Test case not found.', { code: 'TEST_CASE_NOT_FOUND' });

/**
 * Loads a test case. When `projectId` is given, a test case from another project
 * is reported as not found, so actions cannot cross project boundaries.
 */
async function loadTestCase(testCaseId, projectId) {
  const testCase = await repository.findTestCase(testCaseId);
  if (!testCase || (projectId !== undefined && testCase.projectId !== projectId)) throw notFound();
  return testCase;
}

async function assertProjectExists(projectId) {
  if (!(await findProjectById(projectId))) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
}

export async function listTestCases(filters) {
  if (filters.projectId) await assertProjectExists(filters.projectId);
  return {
    testCases: await repository.findTestCases(filters),
    counts: await repository.countTestCasesByStatus(filters.projectId || null),
  };
}

export async function getTestCase(testCaseId) {
  const testCase = await loadTestCase(testCaseId);
  return { ...testCase, reviewHistory: await repository.findReviewHistory(testCaseId) };
}

export async function updateTestCase(testCaseId, { projectId, ...changes }) {
  const testCase = await loadTestCase(testCaseId, projectId);
  await repository.updateTestCase(testCaseId, changes, testCase.reviewStatus);
  return getTestCase(testCaseId);
}

async function review(testCaseId, projectId, action) {
  const testCase = await loadTestCase(testCaseId, projectId);
  const { from, to } = TRANSITIONS[action];
  if (!from.includes(testCase.reviewStatus)) {
    throw new ApiError(409, `This test case is already ${testCase.reviewStatus.toLowerCase()}.`, {
      code: 'INVALID_STATUS_TRANSITION',
    });
  }
  // Conditional update: fails if someone else changed the status meanwhile.
  if (!(await repository.changeReviewStatus(testCaseId, testCase.reviewStatus, to, action))) {
    throw new ApiError(409, 'This test case was changed by another request. Reload and try again.', {
      code: 'REVIEW_CONFLICT',
    });
  }
  return getTestCase(testCaseId);
}

export const approveTestCase = (testCaseId, projectId) => review(testCaseId, projectId, 'APPROVE');
export const rejectTestCase = (testCaseId, projectId) => review(testCaseId, projectId, 'REJECT');

export async function listGenerations(projectId) {
  await assertProjectExists(projectId);
  return repository.findGenerationsByProject(projectId);
}

export async function getGeneration(generationId) {
  const generation = await repository.findGeneration(generationId);
  if (!generation) throw new ApiError(404, 'Generation not found.', { code: 'GENERATION_NOT_FOUND' });
  return { ...generation, testCases: await repository.findTestCases({ generationId }) };
}

export const getTestCaseCounts = () => repository.countTestCasesByStatus();
