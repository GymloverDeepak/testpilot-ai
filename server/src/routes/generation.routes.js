import { Router } from 'express';

import validate from '../middleware/validate.js';
import { generationIdParams } from '../validators/testCase.schemas.js';
import * as controller from '../controllers/testCase.controller.js';

const router = Router();

router.get('/:generationId', validate({ params: generationIdParams }), controller.getGeneration);

export default router;
