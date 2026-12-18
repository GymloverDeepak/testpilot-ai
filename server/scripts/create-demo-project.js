// Creates the "Demo E-Commerce Website Testing" project through the running
// backend API and generates AI test cases for it with Gemini.
//
// Usage (with the backend running):   npm run demo:create --prefix server
// Optional: API_URL=http://localhost:5000/api
//
// Safe to run again: an existing demo project, document or test cases are reused,
// nothing is deleted, and only the missing number of test cases is generated.
// Every test case comes from a real Gemini call through the normal generation
// API; if Gemini fails the script stops and reports the error.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API_URL = (process.env.API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
const TARGET_TEST_CASES = 30;
const MAX_ROUNDS = 3;
const GENERATION_TIMEOUT_MS = 6 * 60 * 1000;

const PROJECT = {
  name: 'Demo E-Commerce Website Testing',
  githubUrl: 'https://github.com/saucelabs/sample-app-web',
  applicationUrl: 'https://www.saucedemo.com/',
  description:
    'Web Application. A demo e-commerce application containing user registration, login, product listing, product search, product details, shopping cart, checkout, payment validation, order management and logout.',
};
const ALL_CATEGORIES = ['FUNCTIONAL', 'UI', 'FORM_VALIDATION', 'NEGATIVE', 'NAVIGATION', 'ERROR_HANDLING', 'SECURITY'];

const here = path.dirname(fileURLToPath(import.meta.url));
const REQUIREMENTS_FILE = path.resolve(here, '../../docs/demo/demo-ecommerce-requirements.md');
const REQUIREMENTS_NAME = 'demo-ecommerce-requirements.md';

async function call(method, route, { json, form, timeout = 60000 } = {}) {
  const res = await fetch(`${API_URL}${route}`, {
    method,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body: json ? JSON.stringify(json) : form,
    signal: AbortSignal.timeout(timeout),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(`${method} ${route} -> ${res.status} ${body.code || ''} ${body.message || ''}`.trim());
    error.status = res.status;
    error.code = body.code;
    throw error;
  }
  return body;
}

async function findOrCreateProject() {
  const { data: projects } = await call('GET', '/projects');
  const existing = projects.find((p) => p.name.toLowerCase() === PROJECT.name.toLowerCase());
  if (existing) {
    console.log(`Project exists: #${existing.id} ${existing.name}`);
    return existing;
  }
  const { data } = await call('POST', '/projects', { json: PROJECT, timeout: 120000 });
  console.log(`Project created: #${data.id} ${data.name} (repository ${data.repository?.fullName || PROJECT.githubUrl})`);
  return data;
}

async function ensureRequirements(projectId) {
  const { data: docs } = await call('GET', `/projects/${projectId}/documents`);
  const existing = docs.find((d) => d.originalFilename === REQUIREMENTS_NAME);
  if (existing) {
    console.log(`Requirements document exists: ${existing.originalFilename} (${existing.extractedCharCount} characters)`);
    return existing;
  }
  const content = await fs.readFile(REQUIREMENTS_FILE);
  const form = new FormData();
  form.append('files', new Blob([content], { type: 'text/markdown' }), REQUIREMENTS_NAME);
  const { data } = await call('POST', `/projects/${projectId}/documents`, { form });
  console.log(`Requirements uploaded: ${data[0].originalFilename} (${data[0].extractedCharCount} characters, ${data[0].extractedTextStatus})`);
  return data[0];
}

async function countTestCases(projectId) {
  const { counts } = await call('GET', `/projects/${projectId}/test-cases`);
  return counts;
}

async function main() {
  console.log(`API: ${API_URL}`);
  const { data: gemini } = await call('GET', '/gemini/status');
  if (!gemini.configured) throw new Error('Gemini is not configured on the backend (GEMINI_API_KEY). Nothing was generated.');
  console.log(`Gemini model: ${gemini.model}`);

  const project = await findOrCreateProject();
  await ensureRequirements(project.id);

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const { total } = await countTestCases(project.id);
    const missing = TARGET_TEST_CASES - total;
    if (missing <= 0) break;
    console.log(`Round ${round}: requesting ${missing} test case(s) from Gemini...`);
    const started = Date.now();
    const { data } = await call('POST', `/projects/${project.id}/test-cases/generate`, {
      json: { count: missing, categories: ALL_CATEGORIES },
      timeout: GENERATION_TIMEOUT_MS,
    });
    const g = data.generation;
    console.log(
      `  generation #${g.id}: ${g.status}, model ${g.modelName}, saved ${g.generatedCount}, discarded ${g.discardedCount}, duplicates ${g.duplicateCount} (${Math.round((Date.now() - started) / 1000)} s)`
    );
    if (g.notes) console.log(`  AI notes: ${g.notes}`);
    if (g.generatedCount === 0) break; // nothing new: stop instead of looping
  }

  const counts = await countTestCases(project.id);
  console.log(
    `Done. Project #${project.id}: ${counts.total} test cases (pending ${counts.PENDING}, approved ${counts.APPROVED}, rejected ${counts.REJECTED}).`
  );
  if (counts.total < TARGET_TEST_CASES) {
    console.log(`Note: fewer than ${TARGET_TEST_CASES} test cases were saved. Run the script again to request the rest.`);
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
});
