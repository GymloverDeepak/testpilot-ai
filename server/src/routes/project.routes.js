import { Router } from 'express';

import validate from '../middleware/validate.js';
import { uploadDocumentFiles } from '../middleware/upload.js';
import { authenticationInput, createProjectBody, documentParams, projectIdParams } from '../validators/project.schemas.js';
import ApiError from '../utils/ApiError.js';
import * as projects from '../controllers/project.controller.js';
import * as documents from '../controllers/document.controller.js';
import * as testRuns from '../controllers/testRun.controller.js';
import { startRunBody } from '../validators/testRun.schemas.js';
import * as testCases from '../controllers/testCase.controller.js';
import { generateTestCasesBody, listTestCasesQuery } from '../validators/testCase.schemas.js';

const router = Router();

// Projects
router.get('/', projects.listProjects);
router.post('/', validate({ body: createProjectBody }), projects.createProject);
router.get('/:id', validate({ params: projectIdParams }), projects.getProject);
router.delete('/:id', validate({ params: projectIdParams }), projects.deleteProject);

// Optional login settings ("With Authentication"). Changes must be JSON requests: HTML forms
// cannot send them, and cross-site scripts are stopped by CORS preflight (only CLIENT_URL is allowed).
const requireJson = (req, res, next) =>
  req.is('application/json') ? next() : next(new ApiError(415, 'Send authentication settings as JSON.', { code: 'JSON_REQUIRED' }));
router.get('/:id/authentication', validate({ params: projectIdParams }), projects.getAuthentication);
router.put(
  '/:id/authentication',
  requireJson,
  validate({ params: projectIdParams, body: authenticationInput }),
  projects.updateAuthentication
);
router.delete('/:id/authentication', validate({ params: projectIdParams }), projects.deleteAuthentication);

// Documentation (multipart field "files", up to 5 files of 10 MB)
router.get('/:id/documents', validate({ params: projectIdParams }), documents.listDocuments);
router.post(
  '/:id/documents',
  validate({ params: projectIdParams }),
  documents.checkUploadAllowed,
  uploadDocumentFiles,
  documents.uploadDocuments
);
router.get('/:id/documents/:documentId/text', validate({ params: documentParams }), documents.getDocumentText);
router.delete('/:id/documents/:documentId', validate({ params: documentParams }), documents.deleteDocument);

// AI test generation (Gemini) and the project's test cases
router.post('/:id/analyze', validate({ params: projectIdParams }), testCases.analyzeProject);
router.post(
  '/:id/test-cases/generate',
  validate({ params: projectIdParams, body: generateTestCasesBody }),
  testCases.generateTestCases
);
router.get(
  '/:id/test-cases',
  validate({ params: projectIdParams, query: listTestCasesQuery.omit({ projectId: true }) }),
  testCases.listProjectTestCases
);
router.get('/:id/test-generations', validate({ params: projectIdParams }), testCases.listProjectGenerations);

// Test execution (Phase 5): only approved test cases run.
router.get('/:id/test-runs/plan', validate({ params: projectIdParams }), testRuns.getExecutionPlan);
router.get('/:id/test-runs/compatibility', validate({ params: projectIdParams }), testRuns.getCompatibility);
router.get('/:id/test-runs', validate({ params: projectIdParams }), testRuns.listProjectRuns);
router.post('/:id/test-runs', validate({ params: projectIdParams, body: startRunBody }), testRuns.startRun);

export default router;
