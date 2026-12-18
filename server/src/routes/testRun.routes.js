import { Router } from 'express';

import validate from '../middleware/validate.js';
import { listRunsQuery, reportQuery, runIdParams } from '../validators/testRun.schemas.js';
import * as controller from '../controllers/testRun.controller.js';

const router = Router();

router.get('/', validate({ query: listRunsQuery }), controller.listRuns);
router.get('/:runId', validate({ params: runIdParams }), controller.getRun);
router.get('/:runId/report', validate({ params: runIdParams, query: reportQuery }), controller.downloadReport);
router.post('/:runId/cancel', validate({ params: runIdParams }), controller.cancelRun);

export default router;
