import api from './api.js';

// Calls GET /api/health and returns the response body.
export async function getHealth() {
  const { data } = await api.get('/health');
  return data;
}
