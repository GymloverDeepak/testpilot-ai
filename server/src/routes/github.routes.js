import { Router } from 'express';

import validate from '../middleware/validate.js';
import { verifyRepositoryBody } from '../validators/project.schemas.js';
import { getStatus, verifyRepository } from '../controllers/github.controller.js';

const router = Router();

// POST /api/github/verify  { url }  -> repository summary (nothing is saved)
router.post('/verify', validate({ body: verifyRepositoryBody }), verifyRepository);
// GET /api/github/status  -> { tokenConfigured, rateLimit } (the token itself is never returned)
router.get('/status', getStatus);

export default router;
