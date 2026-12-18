// HTTP handlers for /api/github.
import { verifyRepository as verify } from '../services/project.service.js';
import { getConnectionStatus } from '../services/github.service.js';

export async function verifyRepository(req, res) {
  const repository = await verify(req.validated.body.url);
  res.json({ success: true, message: 'Repository found on GitHub', data: repository });
}

export async function getStatus(req, res) {
  const status = await getConnectionStatus();
  res.json({ success: true, message: 'GitHub connection status', data: status });
}
