import { Router } from 'express';

import validate from '../middleware/validate.js';
import {
  listTestCasesQuery,
  reviewBody,
  testCaseIdParams,
  updateTestCaseBody,
} from '../validators/testCase.schemas.js';
import * as controller from '../controllers/testCase.controller.js';

const router = Router();

router.get('/', validate({ query: listTestCasesQuery }), controller.listTestCases);
router.get('/counts', controller.getTestCaseCounts);
router.get('/:testCaseId', validate({ params: testCaseIdParams }), controller.getTestCase);
router.patch('/:testCaseId', validate({ params: testCaseIdParams, body: updateTestCaseBody }), controller.updateTestCase);
router.post('/:testCaseId/approve', validate({ params: testCaseIdParams, body: reviewBody }), controller.approveTestCase);
router.post('/:testCaseId/reject', validate({ params: testCaseIdParams, body: reviewBody }), controller.rejectTestCase);

export default router;
