import { Router } from 'express';

import validate from '../middleware/validate.js';
import { latestResultsQuery, resultIdParams } from '../validators/testRun.schemas.js';
import * as controller from '../controllers/testRun.controller.js';

const router = Router();

router.get('/latest', validate({ query: latestResultsQuery }), controller.latestResults);
router.get('/:resultId', validate({ params: resultIdParams }), controller.getResult);
router.get('/:resultId/screenshot', validate({ params: resultIdParams }), controller.getScreenshot);

export default router;
