// Loads environment variables from server/.env and exposes a single,
// validated config object. Import this instead of reading process.env directly.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// quiet: dotenv 17+ prints a banner on every load otherwise.
dotenv.config({ quiet: true });

// server/ directory (this file is server/src/config/env.js).
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** GitHub API base URL: must be an https URL without credentials, query or hash. */
function readGitHubApiBaseUrl() {
  const raw = (process.env.GITHUB_API_BASE_URL || 'https://api.github.com').trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('GITHUB_API_BASE_URL in server/.env is not a valid URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('GITHUB_API_BASE_URL must be a plain https:// URL (e.g. https://api.github.com).');
  }
  return url.href.replace(/\/+$/, '');
}

/** Default Gemini model: a stable (non-preview) model that supports structured JSON output. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/** Gemini model id: letters, digits, dots and dashes only (it becomes part of the API path). */
function readGeminiModel() {
  const raw = (process.env.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL;
  if (!/^[a-z0-9][a-z0-9.-]{1,79}$/i.test(raw)) {
    throw new Error('GEMINI_MODEL in server/.env must be a model id such as gemini-3.5-flash-lite.');
  }
  return raw;
}

/** Gemini request timeout in milliseconds (10 s to 5 min, default 120 s). */
function readGeminiTimeout() {
  const value = Number(process.env.GEMINI_TIMEOUT_MS);
  if (!process.env.GEMINI_TIMEOUT_MS) return 120000;
  if (!Number.isInteger(value) || value < 10000 || value > 300000) {
    throw new Error('GEMINI_TIMEOUT_MS must be a whole number between 10000 and 300000.');
  }
  return value;
}

/** Whole-number setting in milliseconds within [min, max], or the default when unset. */
function readMs(name, fallback, min, max) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

const dataDir = path.resolve(SERVER_ROOT, process.env.DATA_DIR || 'data');

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',

  // Storage: SQLite database and uploaded documents (kept out of Git and out of the client).
  dataDir,
  databaseFile: path.join(dataDir, 'testpilot.db'),
  uploadsDir: path.join(dataDir, 'uploads'),

  // GitHub. The token is server-only and must never be sent to the client or logged.
  githubApiBaseUrl: readGitHubApiBaseUrl(),
  githubToken: (process.env.GITHUB_TOKEN || '').trim(),

  // Google Gemini. The key is server-only and must never be sent to the client, stored or logged.
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: readGeminiModel(),
  geminiTimeoutMs: readGeminiTimeout(),

  // Encryption key for project login credentials (AES-256-GCM, server-only, never logged).
  // 32 bytes as 64 hex characters or base64. When unset outside production, a random key is
  // created once in DATA_DIR/credentials.key (see utils/credentialCrypto.js).
  credentialsEncryptionKey: (process.env.CREDENTIALS_ENCRYPTION_KEY || '').trim(),
  credentialsKeyFile: path.join(dataDir, 'credentials.key'),

  // Playwright test execution (Phase 5). Timeouts are configurable; Chromium runs headless
  // unless EXECUTION_HEADLESS=false (useful for watching a run locally).
  screenshotsDir: path.join(dataDir, 'screenshots'),
  execution: {
    actionTimeoutMs: readMs('EXECUTION_ACTION_TIMEOUT_MS', 10000, 1000, 60000),
    navigationTimeoutMs: readMs('EXECUTION_NAVIGATION_TIMEOUT_MS', 30000, 5000, 120000),
    testTimeoutMs: readMs('EXECUTION_TEST_TIMEOUT_MS', 90000, 10000, 600000),
    headless: (process.env.EXECUTION_HEADLESS || 'true').trim().toLowerCase() !== 'false',
  },
};

export default env;
