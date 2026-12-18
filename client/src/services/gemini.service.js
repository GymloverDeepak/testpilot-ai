// Gemini configuration status. The API key stays on the server; these calls
// only return whether it is set and which model is configured.
import api from './api.js';

/** { configured, model, timeoutSeconds } */
export async function getGeminiStatus() {
  const { data } = await api.get('/gemini/status');
  return data.data;
}

/** Checks the key and model with Gemini (no project data is sent). */
export async function testGeminiConnection() {
  const { data } = await api.post('/gemini/test', {}, { timeout: 60000 });
  return data.data;
}
