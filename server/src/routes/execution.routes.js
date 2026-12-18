import { Router } from 'express';

import * as controller from '../controllers/testRun.controller.js';

const router = Router();

router.get('/status', controller.getExecutionStatus);

export default router;
