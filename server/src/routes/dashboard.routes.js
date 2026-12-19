// Dashboard statistics, read from SQLite on every request.
import { Router } from 'express';
import { z } from 'zod';

import validate from '../middleware/validate.js';
import { getDashboardData } from '../db/dashboardRepository.js';
import { findProjectById } from '../db/projectRepository.js';
import ApiError from '../utils/ApiError.js';

const router = Router();

const dashboardQuery = z.object({
  projectId: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, 'Invalid project ID.')
    .transform(Number)
    .optional(),
});

// GET /api/dashboard?projectId=  (all projects when omitted)
router.get('/', validate({ query: dashboardQuery }), async (req, res) => {
  const { projectId } = req.validated.query;
  if (projectId && !(await findProjectById(projectId))) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, message: 'Dashboard statistics', data: await getDashboardData({ projectId }) });
});

export default router;
