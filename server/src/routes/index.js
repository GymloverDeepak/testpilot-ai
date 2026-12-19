// Central API router. Mount each feature's router here.
import { Router } from 'express';
import healthRoutes from './health.routes.js';
import projectRoutes from './project.routes.js';
import githubRoutes from './github.routes.js';
import testCaseRoutes from './testCase.routes.js';
import generationRoutes from './generation.routes.js';
import geminiRoutes from './gemini.routes.js';
import testRunRoutes from './testRun.routes.js';
import testResultRoutes from './testResult.routes.js';
import executionRoutes from './execution.routes.js';
import dashboardRoutes from './dashboard.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/projects', projectRoutes);
router.use('/github', githubRoutes);
router.use('/test-cases', testCaseRoutes);
router.use('/test-generations', generationRoutes);
router.use('/gemini', geminiRoutes);
router.use('/test-runs', testRunRoutes);
router.use('/test-results', testResultRoutes);
router.use('/execution', executionRoutes);
router.use('/dashboard', dashboardRoutes);

export default router;
