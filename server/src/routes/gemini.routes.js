import { Router } from 'express';

import ApiError from '../utils/ApiError.js';
import { assertGeminiConfigured, getGeminiStatus, testGeminiConnection } from '../services/gemini.service.js';

const router = Router();

// GET /api/gemini/status: whether a key is configured and which model is used. Never the key.
router.get('/status', (req, res) => {
  res.json({ success: true, message: 'Gemini configuration status', data: getGeminiStatus() });
});

// POST /api/gemini/test: looks up the configured model (no project data is sent).
// Throttled so the button cannot be used to spam the provider.
const TEST_INTERVAL_MS = 10000;
let lastTestAt = 0;
router.post('/test', async (req, res) => {
  assertGeminiConfigured(); // 503 without using the throttle
  const wait = lastTestAt + TEST_INTERVAL_MS - Date.now();
  if (wait > 0) {
    throw new ApiError(429, `Please wait ${Math.ceil(wait / 1000)} seconds before testing again.`, { code: 'TOO_MANY_REQUESTS' });
  }
  lastTestAt = Date.now();
  const data = await testGeminiConnection();
  res.json({ success: true, message: 'Gemini connection works', data });
});

export default router;
