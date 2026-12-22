// "With Authentication" mode: per-project login settings for Playwright runs.
//  - Optional. Projects without settings keep the existing (unauthenticated) behaviour.
//  - Username and password are encrypted at rest and never returned by the API: responses
//    carry a masked username and "passwordSaved: true" only.
//  - The login URL must be on the same origin as the application URL, so credentials are
//    only ever typed into the application under test.
import ApiError from '../utils/ApiError.js';
import { assertEncryptionAvailable, decryptSecret, encryptSecret } from '../utils/credentialCrypto.js';
import * as repo from '../db/projectAuthRepository.js';

export const AUTH_LIMITS = { username: 256, password: 512, selector: 300, url: 2048 };

/** "alice@example.com" -> "al•••@ex•••"; short values are fully masked. */
export function maskUsername(value) {
  const text = String(value || '');
  const part = (s) => (s.length <= 2 ? '•••' : `${s.slice(0, 2)}•••`);
  const at = text.indexOf('@');
  return at > 0 ? `${part(text.slice(0, at))}@${part(text.slice(at + 1))}` : part(text);
}

const hasControlChars = (text) => /[\u0000-\u001f\u007f]/.test(text);
const blank = (value) => value === undefined || value === null || value === '';

/**
 * Validates "authentication" input against the project's application URL.
 * `existing` (stored settings) lets an update keep the saved username/password when they are omitted.
 * Returns { enabled: false } or { enabled: true, settings: {...plain values} }; throws a 400 with field errors.
 */
export function validateAuthInput(input, applicationUrl, existing = null) {
  if (!input || !input.enabled) return { enabled: false };
  const errors = [];
  const field = (name, message) => errors.push({ field: `authentication.${name}`, message });

  const loginUrlText = String(input.loginUrl || '').trim();
  let loginUrl = null;
  if (!loginUrlText) field('loginUrl', 'Login URL is required when authentication is enabled.');
  else {
    try {
      loginUrl = new URL(loginUrlText);
    } catch {
      /* reported below */
    }
    const appOrigin = (() => {
      try {
        return new URL(applicationUrl).origin;
      } catch {
        return null;
      }
    })();
    if (!loginUrl || !['http:', 'https:'].includes(loginUrl.protocol)) field('loginUrl', 'Enter a full login URL starting with http:// or https://.');
    else if (loginUrl.username || loginUrl.password) field('loginUrl', 'The login URL must not contain a username or password.');
    else if (appOrigin && loginUrl.origin !== appOrigin) {
      field('loginUrl', `The login URL must be on the same site as the application URL (${appOrigin}).`);
    }
  }

  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!username && !existing) field('username', 'User ID / username / email is required when authentication is enabled.');
  if (!password && !existing) field('password', 'Password is required when authentication is enabled.');
  if (username && hasControlChars(username)) field('username', 'User ID must not contain line breaks or control characters.');
  if (password && /[\r\n]/.test(password)) field('password', 'Password must not contain line breaks.');

  const optional = {};
  for (const name of ['usernameSelector', 'passwordSelector', 'submitSelector', 'successCheck']) {
    const value = blank(input[name]) ? null : String(input[name]).trim() || null;
    if (value && hasControlChars(value)) field(name, 'Must be a single line without control characters.');
    optional[name] = value;
  }
  // Success check: a same-origin URL/path, or a CSS / Playwright selector.
  if (optional.successCheck && /^https?:\/\//i.test(optional.successCheck) && loginUrl) {
    try {
      if (new URL(optional.successCheck).origin !== loginUrl.origin) field('successCheck', 'A success URL must be on the same site as the login URL.');
    } catch {
      field('successCheck', 'Enter a valid URL, a path such as /dashboard, or a selector such as #welcome.');
    }
  }

  if (errors.length) throw new ApiError(400, errors[0].message, { code: 'VALIDATION_FAILED', errors });
  return { enabled: true, settings: { loginUrl: loginUrl.href, username, password, ...optional } };
}

/** Encrypts and stores validated settings. Missing username/password keep the stored values. */
export function storeAuthSettings(projectId, settings, existing = null) {
  assertEncryptionAvailable();
  repo.saveAuthSettings(projectId, {
    loginUrl: settings.loginUrl,
    usernameEncrypted: settings.username ? encryptSecret(settings.username, { projectId, field: 'username' }) : existing.usernameEncrypted,
    passwordEncrypted: settings.password ? encryptSecret(settings.password, { projectId, field: 'password' }) : existing.passwordEncrypted,
    usernameSelector: settings.usernameSelector,
    passwordSelector: settings.passwordSelector,
    submitSelector: settings.submitSelector,
    successCheck: settings.successCheck,
  });
}

/** What the API shows about a project's authentication. Never contains the password or the full username. */
export function publicAuthentication(projectId) {
  const row = repo.findAuthSettings(projectId);
  if (!row) return { enabled: false };
  let username = null;
  let status = 'ready';
  let problem = null;
  try {
    username = maskUsername(decryptSecret(row.usernameEncrypted, { projectId, field: 'username' }));
    decryptSecret(row.passwordEncrypted, { projectId, field: 'password' });
  } catch (error) {
    status = 'error';
    problem = `${error.message} Enter the user ID and password again.`;
  }
  return {
    enabled: true,
    status,
    problem,
    loginUrl: row.loginUrl,
    username,
    passwordSaved: true,
    usernameSelector: row.usernameSelector,
    passwordSelector: row.passwordSelector,
    submitSelector: row.submitSelector,
    successCheck: row.successCheck,
    updatedAt: row.updatedAt,
  };
}

/** Creates or replaces a project's settings (PUT). { enabled: false } removes them. */
export function updateAuthentication(project, input) {
  const existing = repo.findAuthSettings(project.id);
  const result = validateAuthInput(input, project.applicationUrl, existing);
  if (!result.enabled) repo.deleteAuthSettings(project.id);
  else storeAuthSettings(project.id, result.settings, existing);
  return publicAuthentication(project.id);
}

export function removeAuthentication(projectId) {
  repo.deleteAuthSettings(projectId);
  return { enabled: false };
}

/** True when the project runs in "With Authentication" mode. */
export const isAuthenticationEnabled = (projectId) => Boolean(repo.findAuthSettings(projectId));

/**
 * Settings for a test run, decrypted in memory only for the run. Returns null when
 * authentication is disabled; otherwise { loginUrl, ..., username, password } or,
 * when the credentials cannot be used, { ..., problem } (a configuration error).
 */
export function loadRunAuthentication(projectId) {
  const row = repo.findAuthSettings(projectId);
  if (!row) return null;
  const config = {
    loginUrl: row.loginUrl,
    usernameSelector: row.usernameSelector,
    passwordSelector: row.passwordSelector,
    submitSelector: row.submitSelector,
    successCheck: row.successCheck,
  };
  try {
    const username = decryptSecret(row.usernameEncrypted, { projectId, field: 'username' });
    const password = decryptSecret(row.passwordEncrypted, { projectId, field: 'password' });
    if (!username || !password) return { ...config, problem: 'The saved user ID or password is empty. Enter them again in Authentication Setup.' };
    return { ...config, username, password };
  } catch (error) {
    return { ...config, problem: `${error.message} Enter the user ID and password again in Authentication Setup.` };
  }
}
