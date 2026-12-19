// Dashboard statistics (computed by the backend from SQLite on every request).
import api from './api.js';

/** All projects when projectId is empty. */
export async function getDashboard(projectId) {
  const { data } = await api.get('/dashboard', { params: projectId ? { projectId } : {} });
  return data.data;
}
