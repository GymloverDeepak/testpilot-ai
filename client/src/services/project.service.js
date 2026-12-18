// Project API calls. Each function returns the response's `data` payload.
import api from './api.js';

// Creating a project verifies the repository on GitHub, which can take a few seconds.
const CREATE_TIMEOUT_MS = 60000;

export async function listProjects() {
  const { data } = await api.get('/projects');
  return data.data;
}

export async function getProject(id) {
  const { data } = await api.get(`/projects/${encodeURIComponent(id)}`);
  return data.data;
}

/** @param {{name: string, githubUrl: string, applicationUrl: string, description?: string}} input */
export async function createProject(input) {
  const { data } = await api.post('/projects', input, { timeout: CREATE_TIMEOUT_MS });
  return data.data;
}

export async function deleteProject(id) {
  const { data } = await api.delete(`/projects/${encodeURIComponent(id)}`);
  return data.data;
}
